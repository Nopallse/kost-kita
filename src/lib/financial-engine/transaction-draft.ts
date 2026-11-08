import type { CreateTransactionInput } from "@/schemas/transaction";
import { calculateItemSubtotal, createCustomAllocation, createPersonalAllocation, createSharedAllocation } from "./allocations";
import { validateTransaction } from "./validators";
import type { DomainItem, DomainTransaction } from "./types";

export function buildTransactionDraft(input: CreateTransactionInput): DomainTransaction {
  const items: DomainItem[] = input.items.map((item) => {
    const unitPrice = BigInt(item.unitPrice);
    const subtotal = calculateItemSubtotal(item.quantity, unitPrice);
    const allocations = item.splitType === "PERSONAL"
      ? createPersonalAllocation(subtotal, item.assignedMemberId ?? "")
      : item.splitType === "CUSTOM"
        ? createCustomAllocation(subtotal, item.customAllocations.filter((allocation) => allocation.amount > 0 || subtotal === 0n).map((allocation) => ({ memberId: allocation.memberId, amount: BigInt(allocation.amount) })))
        : createSharedAllocation(subtotal, item.participantMemberIds);
    return { name: item.name.trim(), quantity: item.quantity, unitPrice, subtotal, splitType: item.splitType, allocations };
  });
  const transaction: DomainTransaction = {
    householdId: input.householdId, title: input.title.trim(),
    date: typeof input.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.date)
      ? new Date(`${input.date}T00:00:00+07:00`) : new Date(input.date),
    status: "CONFIRMED", totalAmount: items.reduce((sum, item) => sum + item.subtotal, 0n), items,
    payments: input.payments.map((payment) => ({ memberId: payment.memberId, amount: BigInt(payment.amount) })),
  };
  validateTransaction(transaction);
  return transaction;
}
