import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createClient } = vi.hoisted(() => ({
  createClient: vi.fn(() => ({ $disconnect: vi.fn().mockResolvedValue(undefined) })),
}));
vi.mock("@prisma/client", () => ({ PrismaClient: createClient }));

const cache = globalThis as typeof globalThis & {
  prisma?: unknown;
  prismaDatabaseUrl?: string;
};
const originalClient = cache.prisma;
const originalUrl = cache.prismaDatabaseUrl;
const initialUrl = "postgresql://postgres:test@127.0.0.1:5432/kostkita_test";

beforeEach(() => {
  vi.resetModules();
  createClient.mockClear();
  cache.prisma = undefined;
  cache.prismaDatabaseUrl = undefined;
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("DATABASE_URL", initialUrl);
});

afterEach(() => {
  cache.prisma = originalClient;
  cache.prismaDatabaseUrl = originalUrl;
  vi.unstubAllEnvs();
});

describe("Prisma client across development reloads", () => {
  it("reuses the connection when the database URL stays the same", async () => {
    const first = (await import("@/lib/db")).prisma;
    vi.resetModules();
    const second = (await import("@/lib/db")).prisma;

    expect(second).toBe(first);
    expect(createClient).toHaveBeenCalledTimes(1);
    expect(first.$disconnect).not.toHaveBeenCalled();
  });

  it("uses the new URL and closes the previous connection after an environment reload", async () => {
    const first = (await import("@/lib/db")).prisma;
    const nextUrl = `${initialUrl}?connect_timeout=30`;
    vi.stubEnv("DATABASE_URL", nextUrl);
    vi.resetModules();
    const second = (await import("@/lib/db")).prisma;

    expect(second).not.toBe(first);
    expect(createClient).toHaveBeenLastCalledWith(expect.objectContaining({
      datasources: { db: { url: nextUrl } },
    }));
    expect(first.$disconnect).toHaveBeenCalledOnce();
  });

  it("replaces a legacy cached connection whose database URL is unknown", async () => {
    const legacy = { $disconnect: vi.fn().mockResolvedValue(undefined) };
    cache.prisma = legacy;
    const current = (await import("@/lib/db")).prisma;

    expect(current).not.toBe(legacy);
    expect(legacy.$disconnect).toHaveBeenCalledOnce();
    expect(cache.prismaDatabaseUrl).toBe(initialUrl);
  });
});
