import { beforeEach, describe, expect, it, vi } from "vitest";

const { findMany, getCookie } = vi.hoisted(() => ({ findMany: vi.fn(), getCookie: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { householdMember: { findMany } } }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: getCookie }) }));

import { getHouseholdContext } from "@/lib/active-household";

const memberships = [
  { id: "m1", userId: "u1", householdId: "hA", isActive: true, household: { id: "hA", name: "A" } },
  { id: "m2", userId: "u1", householdId: "hB", isActive: true, household: { id: "hB", name: "B" } },
];

beforeEach(() => {
  vi.resetAllMocks();
  findMany.mockResolvedValue(memberships);
});

describe("Authorized household context", () => {
  it("selects an authorized household consistently from the cookie", async () => {
    getCookie.mockReturnValue({ value: "hB" });
    expect((await getHouseholdContext("u1")).activeMembership?.householdId).toBe("hB");
    expect(findMany).toHaveBeenCalledWith({
      relationLoadStrategy: "join",
      where: { userId: "u1", isActive: true },
      include: { household: true },
      orderBy: [{ joinedAt: "asc" }, { id: "asc" }],
    });
  });

  it.each([undefined, { value: "foreign-household" }, { value: "inactive-household" }])("falls back to the first authorized membership for %j", async (cookie) => {
    getCookie.mockReturnValue(cookie);
    expect((await getHouseholdContext("u1")).activeMembership?.householdId).toBe("hA");
  });

  it("returns no active context when the user has no active memberships", async () => {
    getCookie.mockReturnValue({ value: "hB" });
    findMany.mockResolvedValue([]);
    expect((await getHouseholdContext("u1")).activeMembership).toBeNull();
  });
});
