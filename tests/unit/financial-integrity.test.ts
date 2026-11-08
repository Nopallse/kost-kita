import { describe, expect, it } from "vitest";
import { validateTransaction, type DomainTransaction } from "@/lib/financial-engine";

function transaction(): DomainTransaction {
  return {
    householdId: "h1", title: "Rice", date: new Date("2026-11-07"), status: "CONFIRMED", totalAmount: 100n,
    items: [{ name: "Rice", quantity: 1, unitPrice: 100n, subtotal: 100n, splitType: "SHARED", allocations: [{ memberId: "a", amount: 50n }, { memberId: "b", amount: 50n }] }],
    payments: [{ memberId: "a", amount: 100n }],
  };
}

describe("Financial domain rejects invalid ledger entries even when totals match", () => {
  it("rejects a negative allocation offset by a positive allocation", () => {
    const input = transaction();
    input.items[0].allocations = [{ memberId: "a", amount: -10n }, { memberId: "b", amount: 110n }];
    expect(() => validateTransaction(input)).toThrow();
  });

  it("rejects negative and duplicate payments", () => {
    const input = transaction();
    input.payments = [{ memberId: "a", amount: -10n }, { memberId: "b", amount: 110n }];
    expect(() => validateTransaction(input)).toThrow();
    input.payments = [{ memberId: "a", amount: 50n }, { memberId: "a", amount: 50n }];
    expect(() => validateTransaction(input)).toThrow();
  });

  it("rejects duplicate or empty allocation references", () => {
    const input = transaction();
    input.items[0].allocations[1].memberId = "a";
    expect(() => validateTransaction(input)).toThrow();
    input.items[0].allocations[1].memberId = "";
    expect(() => validateTransaction(input)).toThrow();
  });

  it("requires exactly one responsible member for a personal item", () => {
    const input = transaction();
    input.items[0].splitType = "PERSONAL";
    expect(() => validateTransaction(input)).toThrow();
  });
});
