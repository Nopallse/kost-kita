import { beforeEach, describe, expect, it, vi } from "vitest";

const { revalidateTagMock, unstableCacheMock } = vi.hoisted(() => ({
  revalidateTagMock: vi.fn(),
  unstableCacheMock: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidateTag: revalidateTagMock,
  unstable_cache: unstableCacheMock,
}));

import {
  cachedHouseholdQuery,
  householdCacheTag,
  invalidateHouseholdCache,
} from "@/lib/cache";

beforeEach(() => {
  vi.resetAllMocks();
});

describe("Household server cache helper", () => {
  it("preserves BigInt and Date values across JSON serialization", async () => {
    unstableCacheMock.mockImplementation((fn: () => Promise<unknown>) => async () => {
      const value = await fn();
      return JSON.parse(JSON.stringify(value));
    });

    const inputDate = new Date("2026-11-08T10:00:00.000Z");
    const result = await cachedHouseholdQuery(
      ["test-key", "h1"],
      "h1",
      async () => ({
        total: 150000n,
        createdAt: inputDate,
        nested: [{ amount: 50000n }],
      }),
      60
    );

    expect(result.total).toBe(150000n);
    expect(result.createdAt).toBeInstanceOf(Date);
    expect(result.createdAt.toISOString()).toBe(inputDate.toISOString());
    expect(result.nested[0].amount).toBe(50000n);
    expect(unstableCacheMock).toHaveBeenCalledWith(
      expect.any(Function),
      ["test-key", "h1"],
      { tags: [householdCacheTag("h1")], revalidate: 60 }
    );
  });

  it("falls back to loader outside Next.js incrementalCache context", async () => {
    unstableCacheMock.mockImplementation(() => async () => {
      throw new Error("Invariant: incrementalCache missing in test runtime");
    });

    const result = await cachedHouseholdQuery(
      ["test-key", "h1"],
      "h1",
      async () => ({ count: 3 })
    );

    expect(result).toEqual({ count: 3 });
  });

  it("invalidates the household cache tag", () => {
    invalidateHouseholdCache("h1");
    expect(revalidateTagMock).toHaveBeenCalledWith("household:h1");
  });
});
