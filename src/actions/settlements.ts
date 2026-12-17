"use server";

import { revalidatePath } from "next/cache";
import { invalidateHouseholdCache } from "@/lib/cache";
import { saveSettlementRequest } from "@/lib/settlement-request";
import { createSettlementSchema, type CreateSettlementInput } from "@/schemas/settlement";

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
