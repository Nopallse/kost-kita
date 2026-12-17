"use server";

import { revalidatePath } from "next/cache";
import { invalidateHouseholdCache } from "@/lib/cache";
import { Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireHouseholdMember, AuthorizationError } from "@/lib/auth-guard";
import { createTransactionSchema, updateTransactionSchema, type CreateTransactionInput, type UpdateTransactionInput } from "@/schemas/transaction";
import { previewTransaction, saveTransaction, type TransactionPreview } from "@/lib/transaction-service";
import { toJson } from "@/lib/idempotency";

export type TransactionActionResult<T = unknown> = { success: boolean; data?: T; error?: string };

function refreshTransactions(householdId: string, transactionId?: string) {
  invalidateHouseholdCache(householdId);
  for (const path of ["/transactions", "/dashboard", "/balances", "/reports"]) revalidatePath(path);
  if (transactionId) revalidatePath(`/transactions/${transactionId}`);
}

export async function createTransactionAction(input: CreateTransactionInput): Promise<TransactionActionResult<{ transactionId: string }>> {
  try {
    const transactionId = await saveTransaction(createTransactionSchema.parse(input));
    refreshTransactions(input.householdId, transactionId);
    return { success: true, data: { transactionId } };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Gagal mencatat transaksi" };
  }
}

export async function updateTransactionAction(input: UpdateTransactionInput): Promise<TransactionActionResult<{ transactionId: string }>> {
  try {
    const parsed = updateTransactionSchema.parse(input);
    const transactionId = await saveTransaction(parsed.transaction, parsed);
    refreshTransactions(parsed.transaction.householdId, transactionId);
    return { success: true, data: { transactionId } };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Gagal mengubah transaksi" };
  }
}

export async function previewTransactionAction(input: CreateTransactionInput, edit?: { transactionId: string; expectedVersion: number }): Promise<TransactionActionResult<TransactionPreview>> {
  try {
    const parsed = edit ? updateTransactionSchema.parse({ transaction: input, ...edit }) : { transaction: createTransactionSchema.parse(input) };
    return { success: true, data: await previewTransaction(parsed.transaction, edit) };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Gagal memeriksa transaksi" };
  }
}

export async function voidTransactionAction(householdId: string, transactionId: string, reason?: string): Promise<TransactionActionResult> {
  try {
    const { user, membership } = await requireHouseholdMember(householdId);
    await prisma.$transaction(async (tx) => {
      const target = await tx.transaction.findFirst({ where: { id: transactionId, householdId }, include: { items: { include: { allocations: true } }, payments: true } });
      if (!target) throw new Error("Transaksi tidak ditemukan");
      if (target.creatorMemberId !== membership.id && membership.role !== Role.ADMIN) throw new AuthorizationError();
      if (target.status === "VOIDED") return;
      await tx.transactionRevision.upsert({ where: { transactionId_version: { transactionId, version: target.version } },
        create: { householdId, transactionId, version: target.version, actorUserId: user.id, snapshot: toJson(target) }, update: {} });
      const changed = await tx.transaction.updateMany({ where: { id: transactionId, householdId, status: "CONFIRMED", version: target.version }, data: { status: "VOIDED", version: { increment: 1 } } });
      if (changed.count !== 1) throw new Error("Transaksi telah berubah. Muat ulang sebelum membatalkan.");
      await tx.transactionRevision.create({ data: { householdId, transactionId, version: target.version + 1, actorUserId: user.id,
        snapshot: toJson({ ...target, status: "VOIDED", version: target.version + 1 }) } });
      await tx.auditLog.create({ data: { householdId, entityType: "TRANSACTION", entityId: transactionId, action: "VOID", actorUserId: user.id,
        metadata: { title: target.title, totalAmount: target.totalAmount.toString(), reason: reason?.slice(0, 500) || "Dibatalkan oleh pencatat atau Admin" } } });
    });
    refreshTransactions(householdId, transactionId);
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Gagal membatalkan transaksi" };
  }
}
