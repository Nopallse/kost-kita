"use server";

import { revalidatePath } from "next/cache";
import { invalidateHouseholdCache } from "@/lib/cache";
import { requireHouseholdMember } from "@/lib/auth-guard";
import { transitionSettlement } from "@/lib/settlement-service";
import { saveSettlementRequest } from "@/lib/settlement-request";
import { createSettlementSchema, confirmSettlementSchema, rejectSettlementSchema,
  type CreateSettlementInput, type ConfirmSettlementInput, type RejectSettlementInput } from "@/schemas/settlement";

export type SettlementActionResult<T = unknown> = { success: boolean; data?: T; error?: string };

function refreshSettlements(householdId: string) {
  invalidateHouseholdCache(householdId);
  for (const path of ["/balances", "/settlements", "/dashboard", "/household"]) revalidatePath(path);
}

export async function createSettlementAction(input: CreateSettlementInput): Promise<SettlementActionResult<{ settlementId: string }>> {
  try {
    const parsed = createSettlementSchema.parse(input);
    const settlementId = await saveSettlementRequest(parsed);
    refreshSettlements(parsed.householdId);
    return { success: true, data: { settlementId } };
  } catch (error) { return { success: false, error: error instanceof Error ? error.message : "Gagal mencatat pelunasan" }; }
}

export async function confirmSettlementAction(input: ConfirmSettlementInput): Promise<SettlementActionResult> {
  try {
    const { householdId, settlementId } = confirmSettlementSchema.parse(input);
    const { user, membership } = await requireHouseholdMember(householdId);
    await transitionSettlement({ householdId, settlementId, status: "CONFIRMED", actor: { userId: user.id, memberId: membership.id, role: membership.role } });
    refreshSettlements(householdId); return { success: true };
  } catch (error) { return { success: false, error: error instanceof Error ? error.message : "Gagal mengonfirmasi pelunasan" }; }
}

export async function rejectSettlementAction(input: RejectSettlementInput): Promise<SettlementActionResult> {
  try {
    const { householdId, settlementId, reason } = rejectSettlementSchema.parse(input);
    const { user, membership } = await requireHouseholdMember(householdId);
    await transitionSettlement({ householdId, settlementId, status: "REJECTED", reason, actor: { userId: user.id, memberId: membership.id, role: membership.role } });
    refreshSettlements(householdId); return { success: true };
  } catch (error) { return { success: false, error: error instanceof Error ? error.message : "Gagal menolak pelunasan" }; }
}
