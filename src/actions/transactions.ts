"use server";

import { revalidatePath } from "next/cache";
import { invalidateHouseholdCache } from "@/lib/cache";
import { createTransactionSchema, updateTransactionSchema, type CreateTransactionInput, type UpdateTransactionInput } from "@/schemas/transaction";
import { previewTransaction, saveTransaction, voidTransaction, type TransactionPreview } from "@/lib/transaction-service";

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
    await voidTransaction(householdId, transactionId, reason);
    refreshTransactions(householdId, transactionId);
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Gagal membatalkan transaksi" };
  }
}
