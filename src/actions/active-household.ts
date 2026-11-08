"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireHouseholdMember } from "@/lib/auth-guard";
import { setActiveHouseholdCookie } from "@/lib/active-household";

export async function switchHouseholdAction(householdId: string): Promise<{ success: boolean; error?: string }> {
  try {
    const id = z.string().trim().min(1).parse(householdId);
    await requireHouseholdMember(id);
    await setActiveHouseholdCookie(id);
    revalidatePath("/", "layout");
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Gagal mengganti rumah tangga" };
  }
}
