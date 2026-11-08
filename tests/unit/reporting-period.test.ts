import { describe, expect, it } from "vitest";
import { jakartaMonth, jakartaDayBoundary, monthBounds, validDateOnly } from "@/lib/reporting-period";
import { transactionFiltersSchema, transactionWhere } from "@/schemas/transaction-filters";

describe("Jakarta reporting dates and tenant-scoped filters", () => {
  it("uses Jakarta midnight and an exclusive next-month boundary", () => {
    const range = monthBounds("2026-11");
    expect(range.gte.toISOString()).toBe("2026-10-31T17:00:00.000Z");
    expect(range.lt.toISOString()).toBe("2026-11-30T17:00:00.000Z");
    expect(jakartaMonth(new Date("2026-10-31T18:00:00Z"))).toBe("2026-11");
    expect(jakartaDayBoundary("2026-11-07", true).toISOString()).toBe("2026-11-07T17:00:00.000Z");
  });
  it("rejects nonexistent dates, bad month values and reversed ranges", () => {
    expect(validDateOnly("2026-02-30")).toBe(false);
    expect(() => monthBounds("2026-13")).toThrow();
    expect(transactionFiltersSchema.safeParse({ from: "2026-11-10", to: "2026-11-01" }).success).toBe(false);
  });
  it("keeps the household boundary even when combining search, member and split conditions", () => {
    const filters = transactionFiltersSchema.parse({ q: "beras", memberId: "other-member", splitType: "PERSONAL", categoryId: "other-category" });
    const where = transactionWhere("authorized-household", filters);
    expect(where.householdId).toBe("authorized-household"); expect(where.AND).toHaveLength(3);
    expect(where.categoryId).toBe("other-category");
  });
});
