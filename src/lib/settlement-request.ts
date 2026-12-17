import { Role } from "@prisma/client";
import { requireHouseholdMember, AuthorizationError } from "@/lib/auth-guard";
import { runIdempotentMutation } from "@/lib/idempotency";
import type { CreateSettlementInput } from "@/schemas/settlement";

export async function saveSettlementRequest(input: CreateSettlementInput): Promise<string> {
  const { user, membership } = await requireHouseholdMember(input.householdId);
  const payerMemberId = input.payerMemberId ?? membership.id;
  if (payerMemberId !== membership.id && membership.role !== Role.ADMIN) throw new AuthorizationError("Hanya Admin yang boleh mencatat transfer atas nama anggota lain");
  if (payerMemberId === input.payeeMemberId) throw new Error("Pengirim dan penerima pelunasan tidak boleh sama");
  const { idempotencyKey, ...payload } = input;
  return runIdempotentMutation({ householdId: input.householdId, actorUserId: user.id, operation: "SETTLEMENT_CREATE", key: idempotencyKey, payload }, async (tx, settlementId) => {
    // Former members can settle historical obligations; recording on behalf of them requires an active Admin.
    const participants = await tx.householdMember.findMany({ where: { householdId: input.householdId, id: { in: [payerMemberId, input.payeeMemberId] } }, select: { id: true } });
    if (participants.length !== 2) throw new Error("Pengirim dan penerima harus anggota dari rumah tangga yang sama");
    if (input.proofAttachmentId && !await tx.attachment.findFirst({ where: { id: input.proofAttachmentId, householdId: input.householdId }, select: { id: true } })) throw new Error("Bukti transfer tidak ditemukan dalam rumah tangga ini");
    const confirmedAt = new Date();
    await tx.settlement.create({ data: {
      id: settlementId, householdId: input.householdId, payerMemberId, payeeMemberId: input.payeeMemberId,
      amount: BigInt(input.amount), status: "CONFIRMED", confirmedAt, notes: input.notes || null,
      proofUrl: input.proofAttachmentId ? `/api/attachments/${input.proofAttachmentId}` : input.proofUrl || null,
    } });
    await tx.auditLog.create({ data: { householdId: input.householdId, entityType: "SETTLEMENT", entityId: settlementId, action: "RECORD_SETTLEMENT", actorUserId: user.id,
      metadata: { amount: input.amount.toString(), payerMemberId, payeeMemberId: input.payeeMemberId, confirmedAt: confirmedAt.toISOString(), recordedOnBehalf: payerMemberId !== membership.id } } });
  });
}
