import { describe, expect, it } from "vitest";
import { idrAmountSchema } from "@/schemas/money";
import { createTransactionSchema, transactionItemSchema, transactionPaymentSchema } from "@/schemas/transaction";
import { createSettlementSchema } from "@/schemas/settlement";
import { formatIDR, formatNetBalance } from "@/lib/utils";

describe("Integer IDR input boundaries", () => {
  it.each([10.6, "10.6", "9007199254740990.8", -1, Number.MAX_SAFE_INTEGER + 1, "9007199254740992", Infinity, NaN, null, false, ""])(
    "rejects fractional, unsafe or nonnumeric amount %s", (amount) => {
      expect(idrAmountSchema.safeParse(amount).success).toBe(false);
    }
  );

  it.each([0, 1, 100000, Number.MAX_SAFE_INTEGER, "100000"])("accepts integer amount %s", (amount) => {
    expect(idrAmountSchema.parse(amount)).toBe(Number(amount));
  });

  it("uses the same boundary for prices, custom allocations, payments and settlements", () => {
    expect(transactionItemSchema.safeParse({ name: "Rice", unitPrice: 10.6 }).success).toBe(false);
    expect(transactionItemSchema.safeParse({ name: "Rice", unitPrice: 11, customAllocations: [{ memberId: "a", amount: 10.6 }] }).success).toBe(false);
    expect(transactionPaymentSchema.safeParse({ memberId: "a", amount: 10.6 }).success).toBe(false);
    expect(createSettlementSchema.safeParse({ householdId: "h1", payeeMemberId: "a", amount: 10.6 }).success).toBe(false);
  });

  it("rejects a total beyond the safe form range even when each input is safe", () => {
    expect(createTransactionSchema.safeParse({
      householdId: "h1", title: "Large transaction",
      items: [{ name: "Rice", quantity: 2, unitPrice: Number.MAX_SAFE_INTEGER }],
      payments: [{ memberId: "a", amount: 1 }],
    }).success).toBe(false);
  });

  it("rejects invalid dates and duplicate payers", () => {
    const input = { householdId: "h1", title: "Rice", items: [{ name: "Rice", unitPrice: 100 }], payments: [{ memberId: "a", amount: 100 }] };
    expect(createTransactionSchema.safeParse({ ...input, date: "invalid" }).success).toBe(false);
    expect(createTransactionSchema.safeParse({ ...input, payments: [{ memberId: "a", amount: 50 }, { memberId: "a", amount: 50 }] }).success).toBe(false);
  });

  it("formats BigInt without losing Rupiah precision", () => {
    expect(formatIDR(9007199254740993n)).toContain("9.007.199.254.740.993");
    expect(() => formatNetBalance(10.6)).toThrow(RangeError);
  });
});
