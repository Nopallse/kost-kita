import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma, Role, SettlementStatus } from "@prisma/client";
import type { CreateTransactionInput } from "@/schemas/transaction";

const { db, auth, cookieSet } = vi.hoisted(() => ({
  db: {
    $transaction: vi.fn(),
    householdMember: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), count: vi.fn(), update: vi.fn() },
    household: { findUnique: vi.fn() },
    category: { findFirst: vi.fn() },
    transaction: { create: vi.fn() },
    transactionItem: { createMany: vi.fn() },
    itemAllocation: { createMany: vi.fn() },
    transactionPayment: { createMany: vi.fn() },
    settlement: { findFirst: vi.fn(), updateMany: vi.fn(), create: vi.fn() },
    auditLog: { create: vi.fn() },
    mutationRequest: { findUnique: vi.fn(), create: vi.fn() },
    transactionRevision: { create: vi.fn() },
  },
  auth: vi.fn(),
  cookieSet: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ prisma: db }));
vi.mock("@/lib/auth", () => ({ auth }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: cookieSet }) }));

import { toggleMemberActiveAction, updateMemberRoleAction, joinHouseholdAction } from "@/actions/household";
import { createTransactionAction } from "@/actions/transactions";
import { confirmSettlementAction, rejectSettlementAction, createSettlementAction } from "@/actions/settlements";
import { switchHouseholdAction } from "@/actions/active-household";

const members = [
  { id: "admin-a", userId: "user-a", householdId: "hA", role: Role.ADMIN, isActive: true, household: { id: "hA", name: "A" } },
  { id: "member-a", userId: "user-b", householdId: "hA", role: Role.MEMBER, isActive: true, household: { id: "hA", name: "A" } },
  { id: "inactive-a", userId: "user-c", householdId: "hA", role: Role.MEMBER, isActive: false, household: { id: "hA", name: "A" } },
  { id: "member-b", userId: "user-d", householdId: "hB", role: Role.MEMBER, isActive: true, household: { id: "hB", name: "B" } },
];

function validTransaction(): CreateTransactionInput {
  return {
    householdId: "hA", title: "Belanja bersama", date: "2026-11-07",
    items: [{ name: "Rice", quantity: 1, unitPrice: 100001, splitType: "SHARED", participantMemberIds: ["admin-a", "member-a"], customAllocations: [] }],
    payments: [{ memberId: "admin-a", amount: 100001 }],
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  auth.mockResolvedValue({ user: { id: "user-a" } });
  db.$transaction.mockImplementation(async (operation: (tx: typeof db) => Promise<unknown>) => operation(db));
  db.householdMember.findUnique.mockImplementation(async ({ where }) => {
    const key = where.householdId_userId;
    return members.find((member) => key ? member.householdId === key.householdId && member.userId === key.userId : member.id === where.id) ?? null;
  });
  db.householdMember.findFirst.mockImplementation(async ({ where }) => members.find((member) => member.id === where.id && member.householdId === where.householdId && (where.isActive === undefined || member.isActive === where.isActive)) ?? null);
  db.householdMember.findMany.mockImplementation(async ({ where }) => members.filter((member) => member.householdId === where.householdId && member.isActive && where.id.in.includes(member.id)));
  db.householdMember.count.mockResolvedValue(0);
  db.householdMember.update.mockResolvedValue({});
  db.category.findFirst.mockResolvedValue(null);
  db.transaction.create.mockResolvedValue({ id: "tx1" });
  db.transactionItem.createMany.mockResolvedValue({ count: 1 });
  db.auditLog.create.mockResolvedValue({});
  db.mutationRequest.findUnique.mockResolvedValue(null);
  db.mutationRequest.create.mockResolvedValue({});
  db.transactionRevision.create.mockResolvedValue({});
});

describe("Household member mutation authorization", () => {
  it("rejects role changes against another household", async () => {
    expect((await updateMemberRoleAction("hA", "member-b", Role.ADMIN)).success).toBe(false);
    expect(db.householdMember.update).not.toHaveBeenCalled();
    expect(db.auditLog.create).not.toHaveBeenCalled();
  });

  it.each([true, false])("rejects cross-household activation=%s", async (active) => {
    expect((await toggleMemberActiveAction("hA", "member-b", active)).success).toBe(false);
    expect(db.householdMember.update).not.toHaveBeenCalled();
  });

  it("checks runtime role and boolean inputs", async () => {
    expect((await updateMemberRoleAction("hA", "member-a", "SUPERUSER" as Role)).success).toBe(false);
    expect((await toggleMemberActiveAction("hA", "member-a", "true" as unknown as boolean)).success).toBe(false);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("permits a same-household change with a scoped update and audit", async () => {
    expect((await updateMemberRoleAction("hA", "member-a", Role.ADMIN)).success).toBe(true);
    expect(db.householdMember.update).toHaveBeenCalledWith({ where: { id: "member-a", householdId: "hA" }, data: { role: Role.ADMIN } });
    expect(db.auditLog.create).toHaveBeenCalledOnce();
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
  });

  it.each(["demote", "deactivate"])("preserves the final active admin when asked to %s", async (operation) => {
    const result = operation === "demote" ? await updateMemberRoleAction("hA", "admin-a", Role.MEMBER) : await toggleMemberActiveAction("hA", "admin-a", false);
    expect(result.success).toBe(false);
    expect(db.householdMember.update).not.toHaveBeenCalled();
  });

  it("retries a serialization conflict and rechecks authorization", async () => {
    db.$transaction.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("conflict", { code: "P2034", clientVersion: "6" }));
    expect((await updateMemberRoleAction("hA", "member-a", Role.ADMIN)).success).toBe(true);
    expect(db.$transaction).toHaveBeenCalledTimes(2);
    expect(db.auditLog.create).toHaveBeenCalledOnce();
  });

  it("does not let an inactive member reactivate using an invite code", async () => {
    auth.mockResolvedValue({ user: { id: "user-c" } });
    db.household.findUnique.mockResolvedValue({ id: "hA" });
    const form = new FormData();
    form.set("inviteCode", "ABCD1234");
    expect((await joinHouseholdAction(null, form)).success).toBe(false);
    expect(db.householdMember.update).not.toHaveBeenCalled();
    expect(cookieSet).not.toHaveBeenCalled();
  });

  it("rejects mutations by an unauthenticated user or ordinary member", async () => {
    auth.mockResolvedValueOnce(null);
    expect((await updateMemberRoleAction("hA", "member-a", Role.ADMIN)).success).toBe(false);
    auth.mockResolvedValue({ user: { id: "user-b" } });
    expect((await updateMemberRoleAction("hA", "member-a", Role.ADMIN)).success).toBe(false);
    expect(db.householdMember.update).not.toHaveBeenCalled();
  });
});

describe("Transaction relationship integrity", () => {
  it.each(["SHARED", "PERSONAL", "CUSTOM"] as const)("rejects foreign members in %s allocations", async (splitType) => {
    const input = validTransaction();
    Object.assign(input.items[0], { splitType, participantMemberIds: ["member-b"], assignedMemberId: "member-b", customAllocations: [{ memberId: "member-b", amount: 100001 }] });
    expect((await createTransactionAction(input)).success).toBe(false);
    expect(db.transaction.create).not.toHaveBeenCalled();
  });

  it.each(["member-b", "inactive-a"])("rejects foreign or inactive payer %s", async (memberId) => {
    const input = validTransaction();
    input.payments[0].memberId = memberId;
    expect((await createTransactionAction(input)).success).toBe(false);
    expect(db.transaction.create).not.toHaveBeenCalled();
  });

  it("rejects a foreign category before creating financial rows", async () => {
    expect((await createTransactionAction({ ...validTransaction(), categoryId: "category-b" })).success).toBe(false);
    expect(db.category.findFirst).toHaveBeenCalledWith({ where: { id: "category-b", householdId: "hA" }, select: { id: true } });
    expect(db.transaction.create).not.toHaveBeenCalled();
  });

  it("rejects fractional money before opening a transaction", async () => {
    const input = validTransaction();
    input.items[0].unitPrice = 10.6;
    input.payments[0].amount = 10.6;
    expect((await createTransactionAction(input)).success).toBe(false);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("persists exact allocations and multiple payers for a valid transaction", async () => {
    const input = validTransaction();
    input.payments = [{ memberId: "admin-a", amount: 70000 }, { memberId: "member-a", amount: 30001 }];
    expect((await createTransactionAction(input)).success).toBe(true);
    expect(db.transaction.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ householdId: "hA", totalAmount: 100001n }) }));
    const createdItems = db.transactionItem.createMany.mock.calls[0][0].data;
    expect(createdItems).toHaveLength(1);
    const itemId = createdItems[0].id;
    expect(db.itemAllocation.createMany).toHaveBeenCalledWith({ data: [
      { transactionItemId: itemId, memberId: "admin-a", amount: 50001n },
      { transactionItemId: itemId, memberId: "member-a", amount: 50000n },
    ] });
    const transactionId = db.transaction.create.mock.calls[0][0].data.id;
    expect(db.transactionPayment.createMany).toHaveBeenCalledWith({ data: [
      { transactionId, memberId: "admin-a", amount: 70000n },
      { transactionId, memberId: "member-a", amount: 30001n },
    ] });
    expect(db.auditLog.create).toHaveBeenCalledOnce();
  });
});

describe("Settlement terminal decisions", () => {
  let row: { id: string; householdId: string; payerMemberId: string; payeeMemberId: string; amount: bigint; status: SettlementStatus; confirmedAt: Date | null };
  const input = { householdId: "hA", settlementId: "s1" };

  beforeEach(() => {
    row = { id: "s1", householdId: "hA", payerMemberId: "member-a", payeeMemberId: "admin-a", amount: 50000n, status: SettlementStatus.PENDING, confirmedAt: null };
    db.settlement.findFirst.mockImplementation(async ({ where }) => where.householdId === row.householdId && where.id === row.id ? { ...row } : null);
    db.settlement.updateMany.mockImplementation(async ({ where, data }) => {
      if (where.householdId !== row.householdId || where.id !== row.id || where.status !== row.status) return { count: 0 };
      Object.assign(row, data);
      return { count: 1 };
    });
  });

  it("confirms repeated requests once and writes one audit event", async () => {
    expect((await confirmSettlementAction(input)).success).toBe(true);
    expect((await confirmSettlementAction(input)).success).toBe(true);
    expect(row.status).toBe("CONFIRMED");
    expect(row.confirmedAt).toBeInstanceOf(Date);
    expect(db.auditLog.create).toHaveBeenCalledOnce();
  });

  it("keeps concurrent confirmations idempotent", async () => {
    const results = await Promise.all([confirmSettlementAction(input), confirmSettlementAction(input)]);
    expect(results.every((result) => result.success)).toBe(true);
    expect(db.auditLog.create).toHaveBeenCalledOnce();
  });

  it.each(["confirm-first", "reject-first"])("allows only one decision in a concurrent %s race", async (order) => {
    const results = await Promise.all(order === "confirm-first"
      ? [confirmSettlementAction(input), rejectSettlementAction(input)]
      : [rejectSettlementAction(input), confirmSettlementAction(input)]);
    expect(results.filter((result) => result.success)).toHaveLength(1);
    expect(db.auditLog.create).toHaveBeenCalledOnce();
    expect(row.status).toBe(order === "confirm-first" ? "CONFIRMED" : "REJECTED");
    expect(Boolean(row.confirmedAt)).toBe(row.status === "CONFIRMED");
  });

  it("does not confirm a rejected settlement or duplicate rejection audits", async () => {
    expect((await rejectSettlementAction(input)).success).toBe(true);
    expect((await rejectSettlementAction(input)).success).toBe(true);
    expect((await confirmSettlementAction(input)).success).toBe(false);
    expect(row.status).toBe("REJECTED");
    expect(db.auditLog.create).toHaveBeenCalledOnce();
  });

  it("checks the recipient even when a settlement is already confirmed", async () => {
    row.status = "CONFIRMED";
    auth.mockResolvedValue({ user: { id: "user-b" } });
    expect((await confirmSettlementAction(input)).success).toBe(false);
    expect(db.settlement.updateMany).not.toHaveBeenCalled();
  });

  it("rejects a settlement outside the actor's household", async () => {
    row.householdId = "hB";
    expect((await confirmSettlementAction(input)).success).toBe(false);
    expect(db.settlement.updateMany).not.toHaveBeenCalled();
  });

  it("rejects fractional amounts and recipients from another household", async () => {
    expect((await createSettlementAction({ householdId: "hA", payeeMemberId: "member-a", amount: 1.5 })).success).toBe(false);
    expect((await createSettlementAction({ householdId: "hA", payeeMemberId: "member-b", amount: 100 })).success).toBe(false);
    expect(db.settlement.create).not.toHaveBeenCalled();
  });
});

describe("Active household switching", () => {
  it("stores a household only after checking active membership", async () => {
    expect((await switchHouseholdAction("hA")).success).toBe(true);
    expect(cookieSet).toHaveBeenCalledWith("kostkita-household", "hA", expect.objectContaining({ httpOnly: true, sameSite: "lax", path: "/" }));
  });

  it("rejects a household the user does not belong to", async () => {
    expect((await switchHouseholdAction("hB")).success).toBe(false);
    expect(cookieSet).not.toHaveBeenCalled();
  });
});
