import { Role, SettlementStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { AuthorizationError } from "@/lib/auth-guard";

type TerminalStatus = typeof SettlementStatus.CONFIRMED | typeof SettlementStatus.REJECTED;

export async function transitionSettlement(input: {
  householdId: string;
  settlementId: string;
  status: TerminalStatus;
  actor: { userId: string; memberId: string; role: Role };
  reason?: string | null;
}): Promise<void> {
  const { householdId, settlementId, status, actor, reason } = input;

  await prisma.$transaction(async (tx) => {
    const where = { id: settlementId, householdId };
    const settlement = await tx.settlement.findFirst({ where });
    if (!settlement) {
      throw new Error("Data pelunasan tidak ditemukan");
    }
    // Authorization also applies to repeated requests for a terminal settlement.
    if (settlement.payeeMemberId !== actor.memberId && actor.role !== Role.ADMIN) {
      throw new AuthorizationError("Hanya penerima dana atau Admin yang berhak memutuskan pelunasan.");
    }
    if (settlement.status === status) return;
    if (settlement.status !== SettlementStatus.PENDING) {
      throw new Error("Pelunasan sudah diputuskan dan tidak dapat diubah. Buat permintaan baru jika ada kekeliruan.");
    }

    const confirmedAt = status === SettlementStatus.CONFIRMED ? new Date() : null;
    // PostgreSQL rechecks this predicate after waiting for a concurrent writer.
    const updated = await tx.settlement.updateMany({
      where: { ...where, status: SettlementStatus.PENDING },
      data: { status, confirmedAt },
    });

    if (updated.count === 0) {
      const current = await tx.settlement.findFirst({ where });
      if (current?.status === status) return;
      throw new Error("Status pelunasan telah berubah. Muat ulang halaman untuk melihat keputusan terbaru.");
    }

    await tx.auditLog.create({
      data: {
        householdId,
        entityType: "SETTLEMENT",
        entityId: settlementId,
        action: status === SettlementStatus.CONFIRMED ? "CONFIRM_SETTLEMENT" : "REJECT_SETTLEMENT",
        actorUserId: actor.userId,
        metadata: status === SettlementStatus.CONFIRMED
          ? { amount: settlement.amount.toString(), confirmedAt: confirmedAt!.toISOString() }
          : { reason: reason || "Ditolak oleh penerima dana" },
      },
    });
  });
}
