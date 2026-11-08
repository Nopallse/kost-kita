import { describe, expect, it } from "vitest";
import { parseReceiptResponse } from "@/schemas/receipt";
import { createTransactionSchema } from "@/schemas/transaction";

const receipt = { suggestedTitle: "Belanja dapur", date: "2026-11-07", items: [{ name: "Beras", quantity: 1, unitPrice: 95000, subtotal: 95000 }], totalAmount: 100000 };
describe("Real receipt output validation and explicit discrepancy review", () => {
  it("preserves the printed total and exposes a difference without inventing an item", () => {
    const parsed = parseReceiptResponse(JSON.stringify(receipt));
    expect(parsed.totalAmount).toBe(100000); expect(parsed.itemsTotal).toBe(95000); expect(parsed.difference).toBe(-5000); expect(parsed.items).toHaveLength(1);
  });
  it.each([10.5, -1, Infinity, "1000"])("rejects a non-integer or wrongly typed AI price %s", (unitPrice) => {
    expect(() => parseReceiptResponse(JSON.stringify({ ...receipt, items: [{ ...receipt.items[0], unitPrice }] }))).toThrow();
  });
  it("rejects an internally inconsistent item instead of silently correcting it", () => {
    expect(() => parseReceiptResponse(JSON.stringify({ ...receipt, items: [{ ...receipt.items[0], quantity: 2 }] }))).toThrow();
  });
  it("does not allow a mismatched receipt to be saved without an explanation", () => {
    const input = { householdId: "h1", title: "Belanja dapur", receiptTotal: 100000,
      items: [{ name: "Beras", quantity: 1, unitPrice: 95000, splitType: "PERSONAL", assignedMemberId: "a" }], payments: [{ memberId: "a", amount: 95000 }] };
    expect(createTransactionSchema.safeParse(input).success).toBe(false);
    expect(createTransactionSchema.safeParse({ ...input, receiptDifferenceReason: "Diskon Rp5.000 belum tercermin pada total tercetak" }).success).toBe(true);
  });
});
