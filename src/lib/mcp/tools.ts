import * as nextCache from "next/cache";
import { SplitType, TransactionStatus } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { invalidateHouseholdCache } from "@/lib/cache";
import { getHouseholdBalanceSummary } from "@/lib/balance-service";
import {
  calculateHouseholdBalances,
  simplifyDebts,
  type DomainTransaction,
} from "@/lib/financial-engine";
import { buildTransactionDraft } from "@/lib/financial-engine/transaction-draft";
import { jakartaDayBoundary, validDateOnly } from "@/lib/reporting-period";
import { saveTransaction, voidTransaction } from "@/lib/transaction-service";
import { createTransactionSchema } from "@/schemas/transaction";
import type { McpHouseholdContext } from "./auth";
import {
  formatMemberDisplayName,
  resolveMemberByName,
  type ActiveHouseholdMemberRecord,
} from "./member-resolver";

export const catatTransaksiInputShape = {
  judul: z
    .string()
    .trim()
    .min(2, "Judul transaksi minimal 2 karakter")
    .max(100, "Judul transaksi maksimal 100 karakter")
    .describe("Judul atau deskripsi singkat transaksi (contoh: 'Belanja Galon & Gas')"),
  nominal: z
    .number({ invalid_type_error: "Nominal harus berupa angka integer positif dalam rupiah" })
    .int("Nominal harus berupa bilangan bulat (integer) dalam rupiah")
    .positive("Nominal harus lebih besar dari 0")
    .max(Number.MAX_SAFE_INTEGER, "Nominal melebihi batas integer aman")
    .describe("Nominal total transaksi dalam rupiah (integer positif, contoh: 50000)"),
  tanggal: z
    .string()
    .trim()
    .refine(validDateOnly, "Tanggal harus berformat YYYY-MM-DD yang valid (contoh: 2026-12-17)")
    .describe("Tanggal transaksi dalam format YYYY-MM-DD (zona waktu Asia/Jakarta)"),
  dibayar_oleh: z
    .string()
    .trim()
    .min(1, "Nama anggota pembayar (dibayar_oleh) wajib diisi")
    .describe("Nama anggota household yang membayar transaksi ini"),
  jenis: z
    .enum(["patungan", "pribadi"], {
      errorMap: () => ({ message: "Jenis transaksi harus 'patungan' atau 'pribadi'" }),
    })
    .describe("Jenis pengeluaran: 'patungan' (dibagi rata ke peserta) atau 'pribadi' (tanggungan pembayar sendiri)"),
  peserta: z
    .array(z.string().trim().min(1, "Nama peserta tidak boleh kosong"))
    .optional()
    .default([])
    .describe("Daftar nama anggota peserta patungan. Wajib diisi jika jenis='patungan', kosongkan jika jenis='pribadi'"),
  catatan: z
    .string()
    .trim()
    .max(500, "Catatan maksimal 500 karakter")
    .optional()
    .describe("Catatan tambahan opsional (maksimal 500 karakter)"),
};

export const catatTransaksiInputSchema = z.object(catatTransaksiInputShape);
export type CatatTransaksiInput = z.infer<typeof catatTransaksiInputSchema>;

export const daftarTransaksiInputShape = {
  batas: z
    .number({ invalid_type_error: "Batas harus berupa angka integer positif" })
    .int("Batas harus berupa bilangan bulat (integer)")
    .positive("Batas minimal 1")
    .max(100, "Batas maksimal 100")
    .optional()
    .default(20)
    .describe("Jumlah maksimal transaksi terbaru yang dikembalikan (default: 20, maks: 100)"),
  tanggal_mulai: z
    .string()
    .trim()
    .refine(validDateOnly, "tanggal_mulai harus berformat YYYY-MM-DD yang valid")
    .optional()
    .describe("Filter tanggal mulai inklusif dalam format YYYY-MM-DD (opsional)"),
  tanggal_selesai: z
    .string()
    .trim()
    .refine(validDateOnly, "tanggal_selesai harus berformat YYYY-MM-DD yang valid")
    .optional()
    .describe("Filter tanggal selesai inklusif dalam format YYYY-MM-DD (opsional)"),
};

export const daftarTransaksiInputSchema = z.object(daftarTransaksiInputShape);
export type DaftarTransaksiInput = z.infer<typeof daftarTransaksiInputSchema>;

export const hapusTransaksiInputShape = {
  id: z
    .string()
    .trim()
    .min(1, "ID transaksi wajib diisi")
    .describe("ID transaksi yang akan dihapus/dibatalkan"),
  alasan: z
    .string()
    .trim()
    .max(500, "Alasan maksimal 500 karakter")
    .optional()
    .describe("Alasan penghapusan/pembatalan transaksi (opsional)"),
};

export const hapusTransaksiInputSchema = z.object(hapusTransaksiInputShape);
export type HapusTransaksiInput = z.infer<typeof hapusTransaksiInputSchema>;

function formatJakartaDate(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function safeRefreshHouseholdPaths(householdId: string, transactionId?: string) {
  invalidateHouseholdCache(householdId);
  try {
    if (typeof nextCache.revalidatePath !== "function") return;
    for (const path of ["/transactions", "/dashboard", "/balances", "/reports"]) {
      nextCache.revalidatePath(path);
    }
    if (transactionId) {
      nextCache.revalidatePath(`/transactions/${transactionId}`);
    }
  } catch {
    // Ignore outside Next.js request context (e.g. unit/integration tests).
  }
}

async function listActiveMembers(householdId: string): Promise<ActiveHouseholdMemberRecord[]> {
  return prisma.householdMember.findMany({
    relationLoadStrategy: "join",
    where: { householdId, isActive: true },
    select: {
      id: true,
      userId: true,
      nickname: true,
      role: true,
      isActive: true,
      user: { select: { name: true, email: true } },
    },
    orderBy: [{ joinedAt: "asc" }, { id: "asc" }],
  });
}

function computeSingleTransactionDebts(
  householdId: string,
  memberNamesById: Map<string, string>,
  domainTx: DomainTransaction
): { dari: string; ke: string; nominal: number }[] {
  const memberIds = Array.from(
    new Set([
      ...domainTx.payments.map((p) => p.memberId),
      ...domainTx.items.flatMap((item) => item.allocations.map((a) => a.memberId)),
    ])
  );
  const report = calculateHouseholdBalances(householdId, memberIds, [domainTx]);
  const debts = simplifyDebts(report.positions);
  return debts.map((debt) => ({
    dari: memberNamesById.get(debt.fromMemberId) ?? "Anggota",
    ke: memberNamesById.get(debt.toMemberId) ?? "Anggota",
    nominal: Number(debt.amount),
  }));
}

export async function executeCatatTransaksi(
  context: McpHouseholdContext,
  rawInput: unknown
) {
  const parsed = catatTransaksiInputSchema.parse(rawInput);

  if (parsed.jenis === "patungan" && parsed.peserta.length === 0) {
    throw new Error("Untuk transaksi patungan, peserta patungan wajib diisi minimal 1 anggota.");
  }
  if (parsed.jenis === "pribadi" && parsed.peserta.length > 0) {
    throw new Error("Untuk transaksi pribadi, peserta patungan harus kosong.");
  }

  const activeMembers = await listActiveMembers(context.household.id);
  if (activeMembers.length === 0) {
    throw new Error(`Tidak ada anggota aktif di household "${context.household.name}".`);
  }

  const payer = resolveMemberByName(parsed.dibayar_oleh, activeMembers, context.household.name);
  const memberNameMap = new Map(
    activeMembers.map((member) => [member.id, formatMemberDisplayName(member)])
  );

  const participantMemberIds =
    parsed.jenis === "patungan"
      ? Array.from(
          new Set(
            parsed.peserta.map(
              (name) => resolveMemberByName(name, activeMembers, context.household.name).id
            )
          )
        )
      : [];

  const createPayload = createTransactionSchema.parse({
    householdId: context.household.id,
    title: parsed.judul,
    date: parsed.tanggal,
    notes: parsed.catatan ?? null,
    items: [
      parsed.jenis === "patungan"
        ? {
            name: parsed.judul,
            quantity: 1,
            unitPrice: parsed.nominal,
            splitType: "SHARED" as const,
            participantMemberIds,
          }
        : {
            name: parsed.judul,
            quantity: 1,
            unitPrice: parsed.nominal,
            splitType: "PERSONAL" as const,
            assignedMemberId: payer.id,
          },
    ],
    payments: [
      {
        memberId: payer.id,
        amount: parsed.nominal,
      },
    ],
  });

  // Build draft using canonical financial engine so we can return exact deterministic split summary
  const draft = buildTransactionDraft(createPayload);

  const transactionId = await saveTransaction(createPayload, undefined, {
    user: context.user,
    membership: context.membership,
  });

  safeRefreshHouseholdPaths(context.household.id, transactionId);

  const pembagian = draft.items[0].allocations.map((allocation) => ({
    nama: memberNameMap.get(allocation.memberId) ?? "Anggota",
    nominal: Number(allocation.amount),
  }));

  const utangDariTransaksi = computeSingleTransactionDebts(
    context.household.id,
    memberNameMap,
    draft
  );

  return {
    id: transactionId,
    household: context.household.name,
    judul: draft.title,
    tanggal: parsed.tanggal,
    nominal: Number(draft.totalAmount),
    jenis: parsed.jenis,
    dibayar_oleh: formatMemberDisplayName(payer),
    catatan: parsed.catatan ?? null,
    pembagian,
    utang_dari_transaksi: utangDariTransaksi,
  };
}

export async function executeDaftarTransaksi(
  context: McpHouseholdContext,
  rawInput: unknown
) {
  const parsed = daftarTransaksiInputSchema.parse(rawInput ?? {});

  if (
    parsed.tanggal_mulai &&
    parsed.tanggal_selesai &&
    parsed.tanggal_mulai > parsed.tanggal_selesai
  ) {
    throw new Error("tanggal_mulai tidak boleh lebih besar dari tanggal_selesai.");
  }

  const dateFilter: { gte?: Date; lt?: Date } = {};
  if (parsed.tanggal_mulai) {
    dateFilter.gte = jakartaDayBoundary(parsed.tanggal_mulai);
  }
  if (parsed.tanggal_selesai) {
    dateFilter.lt = jakartaDayBoundary(parsed.tanggal_selesai, true);
  }

  const transactions = await prisma.transaction.findMany({
    where: {
      householdId: context.household.id,
      status: TransactionStatus.CONFIRMED,
      ...(Object.keys(dateFilter).length > 0 ? { date: dateFilter } : {}),
    },
    include: {
      payments: {
        include: {
          member: {
            select: {
              id: true,
              nickname: true,
              user: { select: { name: true, email: true } },
            },
          },
        },
      },
      items: {
        include: {
          allocations: {
            include: {
              member: {
                select: {
                  id: true,
                  nickname: true,
                  user: { select: { name: true, email: true } },
                },
              },
            },
          },
        },
      },
    },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: parsed.batas,
  });

  const formatted = transactions.map((tx) => {
    const memberNames = new Map<string, string>();
    for (const payment of tx.payments) {
      memberNames.set(payment.memberId, formatMemberDisplayName(payment.member));
    }
    const allocationTotals = new Map<string, bigint>();
    for (const item of tx.items) {
      for (const allocation of item.allocations) {
        memberNames.set(allocation.memberId, formatMemberDisplayName(allocation.member));
        allocationTotals.set(
          allocation.memberId,
          (allocationTotals.get(allocation.memberId) ?? 0n) + allocation.amount
        );
      }
    }

    const domainTx: DomainTransaction = {
      id: tx.id,
      householdId: tx.householdId,
      title: tx.title,
      date: tx.date,
      status: tx.status,
      totalAmount: tx.totalAmount,
      items: tx.items.map((item) => ({
        id: item.id,
        name: item.name,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        subtotal: item.subtotal,
        splitType: item.splitType,
        allocations: item.allocations.map((a) => ({
          memberId: a.memberId,
          amount: a.amount,
        })),
      })),
      payments: tx.payments.map((p) => ({
        memberId: p.memberId,
        amount: p.amount,
      })),
    };

    const splitTypes = new Set(tx.items.map((item) => item.splitType));
    const jenis =
      splitTypes.size === 1
        ? splitTypes.has(SplitType.PERSONAL)
          ? "pribadi"
          : splitTypes.has(SplitType.SHARED)
            ? "patungan"
            : "kustom"
        : "campuran";

    return {
      id: tx.id,
      judul: tx.title,
      tanggal: formatJakartaDate(tx.date),
      nominal: Number(tx.totalAmount),
      jenis,
      catatan: tx.notes ?? null,
      dibayar_oleh: tx.payments.map((p) => ({
        nama: memberNames.get(p.memberId) ?? "Anggota",
        nominal: Number(p.amount),
      })),
      pembagian: Array.from(allocationTotals.entries()).map(([memberId, amount]) => ({
        nama: memberNames.get(memberId) ?? "Anggota",
        nominal: Number(amount),
      })),
      utang: computeSingleTransactionDebts(context.household.id, memberNames, domainTx),
    };
  });

  return {
    household: {
      id: context.household.id,
      nama: context.household.name,
      mata_uang: context.household.currency,
    },
    filter: {
      batas: parsed.batas,
      tanggal_mulai: parsed.tanggal_mulai ?? null,
      tanggal_selesai: parsed.tanggal_selesai ?? null,
    },
    jumlah: formatted.length,
    transaksi: formatted,
  };
}

export async function executeSaldo(context: McpHouseholdContext) {
  const summary = await getHouseholdBalanceSummary(context.household.id, context.user.id);

  return {
    household: {
      id: context.household.id,
      nama: context.household.name,
      mata_uang: context.household.currency,
    },
    zero_sum_valid: summary.report.isReconciled,
    saldo_anggota: summary.enrichedPositions.map((pos) => ({
      nama: pos.name,
      aktif: pos.isActive,
      total_dibayar: Number(pos.totalPaid),
      total_tanggung_jawab: Number(pos.totalResponsibility),
      settlement_dikirim: Number(pos.settlementsSent),
      settlement_diterima: Number(pos.settlementsReceived),
      saldo_bersih: Number(pos.netBalance),
      status: pos.netBalance > 0n ? "piutang" : pos.netBalance < 0n ? "utang" : "lunas",
    })),
    ringkasan_utang: summary.simplifiedDebts.map((debt) => ({
      dari: debt.fromMemberName,
      ke: debt.toMemberName,
      nominal: Number(debt.amount),
    })),
  };
}

export async function executeDaftarAnggota(context: McpHouseholdContext) {
  const activeMembers = await listActiveMembers(context.household.id);

  return {
    household: {
      id: context.household.id,
      nama: context.household.name,
      mata_uang: context.household.currency,
    },
    jumlah_anggota: activeMembers.length,
    anggota: activeMembers.map((member) => ({
      id: member.id,
      nama: formatMemberDisplayName(member),
      nickname: member.nickname,
      nama_user: member.user.name,
      email: member.user.email,
      role: member.role,
      is_current_user: member.userId === context.user.id,
    })),
  };
}

export async function executeHapusTransaksi(
  context: McpHouseholdContext,
  rawInput: unknown
) {
  const parsed = hapusTransaksiInputSchema.parse(rawInput);

  const result = await voidTransaction(
    context.household.id,
    parsed.id,
    parsed.alasan ?? "Dibatalkan melalui MCP",
    {
      user: context.user,
      membership: context.membership,
    }
  );

  safeRefreshHouseholdPaths(context.household.id, result.id);

  return {
    id: result.id,
    judul: result.title,
    nominal: Number(result.totalAmount),
    status: "VOIDED",
    sudah_dibatalkan_sebelumnya: result.alreadyVoided,
    pesan: result.alreadyVoided
      ? `Transaksi "${result.title}" (${result.id}) sudah berstatus dibatalkan (VOIDED).`
      : `Transaksi "${result.title}" (${result.id}) senilai Rp${Number(result.totalAmount).toLocaleString("id-ID")} berhasil dibatalkan dan dikeluarkan dari perhitungan saldo.`,
  };
}
