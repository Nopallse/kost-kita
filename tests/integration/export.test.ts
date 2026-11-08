import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), memberships: vi.fn(), transactions: vi.fn(), getCookie: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/db", () => ({ prisma: { householdMember: { findMany: mocks.memberships }, transaction: { findMany: mocks.transactions } } }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: mocks.getCookie }) }));

import { GET } from "@/app/api/export/route";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.mockResolvedValue({ user: { id: "u1" } });
  mocks.memberships.mockResolvedValue([
    { id: "m1", householdId: "hA", household: { id: "hA", name: "House A" } },
    { id: "m2", householdId: "hB", household: { id: "hB", name: "House B" } },
  ]);
  mocks.getCookie.mockReturnValue({ value: "hB" });
  mocks.transactions.mockResolvedValue([]);
});

describe("CSV export household isolation", () => {
  it("exports the selected authorized household instead of the first membership", async () => {
    const response = await GET(new Request("http://localhost/api/export"));
    expect(response.status).toBe(200);
    expect(mocks.transactions).toHaveBeenCalledWith(expect.objectContaining({ where: { householdId: "hB" } }));
    expect(response.headers.get("Content-Disposition")).toContain("house-b");
    expect(await response.text()).toContain("ID Transaksi");
  });

  it("ignores a forged selection and exports only an authorized household", async () => {
    mocks.getCookie.mockReturnValue({ value: "foreign-household" });
    await GET(new Request("http://localhost/api/export"));
    expect(mocks.transactions).toHaveBeenCalledWith(expect.objectContaining({ where: { householdId: "hA" } }));
  });

  it("returns 401 before reading financial data for an unauthenticated user", async () => {
    mocks.auth.mockResolvedValue(null);
    expect((await GET(new Request("http://localhost/api/export"))).status).toBe(401);
    expect(mocks.transactions).not.toHaveBeenCalled();
    expect(mocks.memberships).not.toHaveBeenCalled();
  });

  it("returns 404 when there is no active household membership", async () => {
    mocks.memberships.mockResolvedValue([]);
    expect((await GET(new Request("http://localhost/api/export"))).status).toBe(404);
    expect(mocks.transactions).not.toHaveBeenCalled();
  });
});
