import { randomUUID } from "node:crypto";
import { Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireHouseholdMember, AuthorizationError } from "@/lib/auth-guard";
import { buildTransactionDraft } from "@/lib/financial-engine/transaction-draft";
import { calculateHouseholdBalances, type DomainTransaction } from "@/lib/financial-engine";
import { getHouseholdBalanceSummaryInTransaction } from "@/lib/balance-service";
import { runIdempotentMutation, toJson } from "@/lib/idempotency";
import type { CreateTransactionInput, UpdateTransactionInput } from "@/schemas/transaction";

const transactionRelations = { items: { include: { allocations: true } }, payments: true } as const;
type StoredTransaction = Prisma.TransactionGetPayload<{ include: typeof transactionRelations }>;

async function validateReferences(tx: Prisma.TransactionClient, input: CreateTransactionInput, draft: DomainTransaction, creatorId: string, previous?: StoredTransaction) {
  const memberIds = [...new Set([creatorId, ...draft.payments.map((p) => p.memberId), ...draft.items.flatMap((item) => item.allocations.map((a) => a.memberId))])];
  const historicalIds = previous ? [...previous.payments.map((p) => p.memberId), ...previous.items.flatMap((item) => item.allocations.map((a) => a.memberId))] : [];
  const [members, category, attachment] = await Promise.all([
    tx.householdMember.findMany({
      where: { householdId: input.householdId, id: { in: memberIds }, ...(previous ? { OR: [{ isActive: true }, { id: { in: historicalIds } }] } : { isActive: true }) }, select: { id: true },
    }),
    input.categoryId ? tx.category.findFirst({ where: { id: input.categoryId, householdId: input.householdId }, select: { id: true } }) : Promise.resolve({ id: "" }),
    input.receiptAttachmentId ? tx.attachment.findFirst({ where: { id: input.receiptAttachmentId, householdId: input.householdId }, select: { id: true } }) : Promise.resolve({ id: "" }),
  ]);
  if (members.length !== memberIds.length) throw new Error("Pembayar dan penanggung jawab harus anggota dari rumah tangga yang sama; anggota keluar hanya boleh dipertahankan pada transaksi historisnya.");
  if (input.categoryId && !category) throw new Error("Kategori tidak ditemukan dalam rumah tangga ini");
  if (input.receiptAttachmentId && !attachment) throw new Error("Lampiran struk tidak ditemukan dalam rumah tangga ini");
}

function headerData(input: CreateTransactionInput, draft: DomainTransaction, previous?: StoredTransaction) {
  return { title: draft.title, date: draft.date, totalAmount: draft.totalAmount, categoryId: input.categoryId || null, notes: input.notes || null,
    receiptUrl: input.receiptAttachmentId ? `/api/attachments/${input.receiptAttachmentId}` : input.receiptAttachmentId === null ? null : previous?.receiptUrl ?? null };
}

async function writeItems(tx: Prisma.TransactionClient, transactionId: string, draft: DomainTransaction) {
  const itemsData: Prisma.TransactionItemCreateManyInput[] = [];
  const allocationsData: Prisma.ItemAllocationCreateManyInput[] = [];

  for (const item of draft.items) {
    const itemId = randomUUID();
    itemsData.push({ id: itemId, transactionId, name: item.name, quantity: item.quantity, unitPrice: item.unitPrice, subtotal: item.subtotal, splitType: item.splitType });
    for (const allocation of item.allocations) {
      allocationsData.push({ transactionItemId: itemId, memberId: allocation.memberId, amount: allocation.amount });
    }
  }

  await tx.transactionItem.createMany({ data: itemsData });
  await Promise.all([
    tx.itemAllocation.createMany({ data: allocationsData }),
    tx.transactionPayment.createMany({ data: draft.payments.map((payment) => ({ transactionId, memberId: payment.memberId, amount: payment.amount })) }),
  ]);
}

export interface TransactionActor {
  user: { id: string };
  membership: { id: string; role: Role; householdId: string };
}

async function resolveTransactionActor(householdId: string, actor?: TransactionActor): Promise<TransactionActor> {
  if (!actor) {
    return requireHouseholdMember(householdId);
  }
  if (actor.membership.householdId !== householdId) {
    throw new AuthorizationError("Anda bukan anggota aktif dari rumah tangga/kost ini.");
  }
  return actor;
}

export async function saveTransaction(
  input: CreateTransactionInput,
  edit?: { transactionId: string; expectedVersion: number },
  actor?: TransactionActor
): Promise<string> {
  const { user, membership } = await resolveTransactionActor(input.householdId, actor);
  const draft = buildTransactionDraft(input);
  const { idempotencyKey, ...payload } = input;
  return runIdempotentMutation({ householdId: input.householdId, actorUserId: user.id,
    operation: edit ? "TRANSACTION_EDIT" : "TRANSACTION_CREATE", key: idempotencyKey, payload: { transaction: payload, edit }, entityId: edit?.transactionId,
  }, async (tx, transactionId) => {
    const previous = edit ? await tx.transaction.findFirst({ where: { id: transactionId, householdId: input.householdId }, include: transactionRelations }) : undefined;
    if (edit && !previous) throw new Error("Transaksi tidak ditemukan");
    if (previous && (previous.creatorMemberId !== membership.id && membership.role !== Role.ADMIN)) throw new AuthorizationError("Hanya pencatat transaksi atau Admin yang dapat mengubah transaksi");
    if (previous && (previous.status !== "CONFIRMED" || previous.version !== edit!.expectedVersion)) throw new Error("Transaksi telah berubah atau dibatalkan. Muat ulang sebelum mengedit.");
    await validateReferences(tx, input, draft, membership.id, previous ?? undefined);
    const header = headerData(input, draft, previous ?? undefined);
    const version = previous ? previous.version + 1 : 1;
    if (previous) {
      await tx.transactionRevision.upsert({ where: { transactionId_version: { transactionId, version: previous.version } },
        create: { householdId: input.householdId, transactionId, version: previous.version, actorUserId: user.id, snapshot: toJson(previous) }, update: {} });
      const changed = await tx.transaction.updateMany({ where: { id: transactionId, householdId: input.householdId, status: "CONFIRMED", version: edit!.expectedVersion }, data: { ...header, version: { increment: 1 } } });
      if (changed.count !== 1) throw new Error("Transaksi baru saja diubah pengguna lain. Muat ulang halaman.");
      // Replace the active projection only after preserving the immutable previous revision.
      await tx.transactionItem.deleteMany({ where: { transactionId } });
      await tx.transactionPayment.deleteMany({ where: { transactionId } });
    } else {
      await tx.transaction.create({ data: { id: transactionId, householdId: input.householdId, creatorMemberId: membership.id, status: "CONFIRMED", version, ...header } });
    }
    await writeItems(tx, transactionId, draft);
    await tx.transactionRevision.create({ data: { householdId: input.householdId, transactionId, version, actorUserId: user.id,
      snapshot: toJson({ ...draft, ...header, id: transactionId, creatorMemberId: previous?.creatorMemberId ?? membership.id, version }) } });
    await tx.auditLog.create({ data: { householdId: input.householdId, entityType: "TRANSACTION", entityId: transactionId,
      action: previous ? "UPDATE" : "CREATE", actorUserId: user.id,
      metadata: { title: draft.title, totalAmount: draft.totalAmount.toString(), version, previousVersion: previous?.version ?? null,
        receiptTotal: input.receiptTotal?.toString() ?? null, receiptDifferenceReason: input.receiptDifferenceReason ?? null } } });
  });
}

export interface TransactionPreview {
  totalAmount: string;
  receiptDifference: string | null;
  members: { memberId: string; name: string; paid: string; responsibility: string; before: string; after: string; change: string }[];
}

export async function previewTransaction(input: CreateTransactionInput, edit?: Pick<UpdateTransactionInput, "transactionId" | "expectedVersion">): Promise<TransactionPreview> {
  const { user, membership } = await requireHouseholdMember(input.householdId);
  const draft = buildTransactionDraft(input);
  return prisma.$transaction(async (tx) => {
    const previous = edit ? await tx.transaction.findFirst({ where: { id: edit.transactionId, householdId: input.householdId }, include: transactionRelations }) : undefined;
    if (edit && (!previous || previous.status !== "CONFIRMED" || previous.version !== edit.expectedVersion)) throw new Error("Transaksi telah berubah. Muat ulang formulir.");
    if (previous && previous.creatorMemberId !== membership.id && membership.role !== Role.ADMIN) throw new AuthorizationError();
    await validateReferences(tx, input, draft, membership.id, previous ?? undefined);
    const balance = await getHouseholdBalanceSummaryInTransaction(tx, input.householdId, user.id);
    const ids = balance.enrichedPositions.map((member) => member.memberId);
    const oldContribution = calculateHouseholdBalances(input.householdId, ids, previous ? [previous] : []);
    const newContribution = calculateHouseholdBalances(input.householdId, ids, [draft]);
    return { totalAmount: draft.totalAmount.toString(), receiptDifference: input.receiptTotal === undefined ? null : (draft.totalAmount - BigInt(input.receiptTotal)).toString(),
      members: balance.enrichedPositions.map((member) => {
        const old = oldContribution.positions.get(member.memberId)!;
        const next = newContribution.positions.get(member.memberId)!;
        const change = next.netBalance - old.netBalance;
        return { memberId: member.memberId, name: member.name, paid: next.totalPaid.toString(), responsibility: next.totalResponsibility.toString(), before: member.netBalance.toString(), after: (member.netBalance + change).toString(), change: change.toString() };
      }) };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

export interface VoidTransactionResult {
  id: string;
  title: string;
  totalAmount: bigint;
  alreadyVoided: boolean;
}

export async function voidTransaction(
  householdId: string,
  transactionId: string,
  reason?: string,
  actor?: TransactionActor
): Promise<VoidTransactionResult> {
  const { user, membership } = await resolveTransactionActor(householdId, actor);
  return prisma.$transaction(async (tx) => {
    const target = await tx.transaction.findFirst({
      where: { id: transactionId, householdId },
      include: transactionRelations,
    });
    if (!target) throw new Error("Transaksi tidak ditemukan");
    if (target.creatorMemberId !== membership.id && membership.role !== Role.ADMIN) {
      throw new AuthorizationError("Hanya pencatat transaksi atau Admin yang dapat membatalkan transaksi");
    }
    if (target.status === "VOIDED") {
      return { id: target.id, title: target.title, totalAmount: target.totalAmount, alreadyVoided: true };
    }
    await tx.transactionRevision.upsert({
      where: { transactionId_version: { transactionId, version: target.version } },
      create: { householdId, transactionId, version: target.version, actorUserId: user.id, snapshot: toJson(target) },
      update: {},
    });
    const changed = await tx.transaction.updateMany({
      where: { id: transactionId, householdId, status: "CONFIRMED", version: target.version },
      data: { status: "VOIDED", version: { increment: 1 } },
    });
    if (changed.count !== 1) throw new Error("Transaksi telah berubah. Muat ulang sebelum membatalkan.");
    await tx.transactionRevision.create({
      data: {
        householdId,
        transactionId,
        version: target.version + 1,
        actorUserId: user.id,
        snapshot: toJson({ ...target, status: "VOIDED", version: target.version + 1 }),
      },
    });
    await tx.auditLog.create({
      data: {
        householdId,
        entityType: "TRANSACTION",
        entityId: transactionId,
        action: "VOID",
        actorUserId: user.id,
        metadata: {
          title: target.title,
          totalAmount: target.totalAmount.toString(),
          reason: reason?.slice(0, 500) || "Dibatalkan oleh pencatat atau Admin",
        },
      },
    });
    return { id: target.id, title: target.title, totalAmount: target.totalAmount, alreadyVoided: false };
  });
}
