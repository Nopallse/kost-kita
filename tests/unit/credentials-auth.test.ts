import { beforeEach, describe, expect, it, vi } from "vitest";

type Authorize = (credentials: Record<string, unknown>) => Promise<unknown>;
const mocks = vi.hoisted(() => ({
  authorize: undefined as Authorize | undefined,
  findUnique: vi.fn(), create: vi.fn(), compare: vi.fn(), hash: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ prisma: { user: { findUnique: mocks.findUnique, create: mocks.create } } }));
vi.mock("@auth/prisma-adapter", () => ({ PrismaAdapter: () => ({}) }));
vi.mock("next-auth/providers/credentials", () => ({ default: (options: { authorize: Authorize }) => options }));
vi.mock("next-auth", () => ({ default: (options: { providers: { authorize: Authorize }[] }) => {
  mocks.authorize = options.providers[0].authorize;
  return { handlers: {}, signIn: vi.fn(), signOut: vi.fn(), auth: vi.fn() };
} }));
vi.mock("bcryptjs", () => ({ default: { compare: mocks.compare, hash: mocks.hash } }));
import "@/lib/auth";

const credentials = { email: "member@example.test", password: "correct-password" };

beforeEach(() => {
  mocks.findUnique.mockReset();
  mocks.create.mockReset();
  mocks.compare.mockReset();
  mocks.hash.mockReset();
});

describe("Credentials provider", () => {
  it.each([null, ""])("rejects an existing account without a password hash (%s)", async (password) => {
    mocks.findUnique.mockResolvedValue({ id: "user1", password });
    expect(await mocks.authorize!(credentials)).toBeNull();
    expect(mocks.compare).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("rejects an incorrect password", async () => {
    mocks.findUnique.mockResolvedValue({ id: "user1", password: "stored-hash" });
    mocks.compare.mockResolvedValue(false);
    expect(await mocks.authorize!(credentials)).toBeNull();
    expect(mocks.compare).toHaveBeenCalledWith("correct-password", "stored-hash");
  });

  it("returns the user only after successful password comparison", async () => {
    const user = { id: "user1", password: "stored-hash" };
    mocks.findUnique.mockResolvedValue(user);
    mocks.compare.mockResolvedValue(true);
    expect(await mocks.authorize!(credentials)).toEqual(user);
  });

  it("rejects invalid credentials before querying the database", async () => {
    expect(await mocks.authorize!({ email: "invalid", password: "1234" })).toBeNull();
    expect(mocks.findUnique).not.toHaveBeenCalled();
  });

  it("preserves hashed registration for a new email", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.hash.mockResolvedValue("new-hash");
    mocks.create.mockResolvedValue({ id: "new-user" });
    expect(await mocks.authorize!({ ...credentials, email: "Member@Example.test" })).toEqual({ id: "new-user" });
    expect(mocks.create).toHaveBeenCalledWith({ data: expect.objectContaining({ email: "member@example.test", password: "new-hash" }) });
  });
});
