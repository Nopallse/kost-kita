import type { CreateTransactionInput } from "@/schemas/transaction";
export interface TransactionMember { id: string; name: string; isActive?: boolean }
export interface TransactionFormProps {
  householdId: string; currentMemberId: string; members: TransactionMember[];
  categories?: { id: string; name: string }[];
  initial?: CreateTransactionInput;
  edit?: { transactionId: string; expectedVersion: number };
}
