"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { invalidateHouseholdCache } from "@/lib/cache";
import { requireHouseholdMember } from "@/lib/auth-guard";
import { prisma } from "@/lib/db";

export async function createCategoryAction(householdId: string, name: string) {
  try {
    const parsed = z.string().trim().min(2).max(40).parse(name);
    const { user } = await requireHouseholdMember(householdId);
    const category = await prisma.$transaction(async (tx) => {
      const existing = await tx.category.findUnique({ where: { householdId_name: { householdId, name: parsed } } });
      if (existing) return existing;
      const created = await tx.category.create({ data: { householdId, name: parsed } });
      await tx.auditLog.create({ data: { householdId, entityType: "CATEGORY", entityId: created.id, action: "CREATE", actorUserId: user.id, metadata: { name: parsed } } });
      return created;
    });
    invalidateHouseholdCache(householdId);
    revalidatePath("/transactions"); revalidatePath("/reports");
    return { success: true as const, data: { id: category.id, name: category.name } };
  } catch (error) { return { success: false as const, error: error instanceof Error ? error.message : "Gagal menambahkan kategori" }; }
}
