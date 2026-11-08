import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
const identity = vi.hoisted(() => ({ userId: "" }));
vi.mock("@/lib/auth", () => ({ auth: async () => ({ user: { id: identity.userId } }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: vi.fn() }) }));
import { prisma } from "@/lib/db";
import { createTransactionAction, updateTransactionAction, voidTransactionAction } from "@/actions/transactions";
import { createSettlementAction, confirmSettlementAction, rejectSettlementAction } from "@/actions/settlements";
import { toggleMemberActiveAction, updateMemberRoleAction } from "@/actions/household";
import { getHouseholdBalanceSummary, getHouseholdBalanceSummaryInTransaction } from "@/lib/balance-service";
import { previewTransaction } from "@/lib/transaction-service";
import { runIdempotentMutation } from "@/lib/idempotency";
import { saveAttachment } from "@/lib/attachments";
import { GET as getAttachment } from "@/app/api/attachments/[id]/route";
import { seedHouseholds, testDb, transactionInput } from "../helpers/postgres-fixture";
import { getMonthlyReport } from "@/lib/monthly-report";
import { getDashboardData } from "@/lib/dashboard-service";

let fixture: Awaited<ReturnType<typeof seedHouseholds>>;
beforeEach(async () => { fixture = await seedHouseholds(); identity.userId = fixture.alice.id; });
afterAll(async () => { await prisma.$disconnect(); await testDb.$disconnect(); });

describe("Real PostgreSQL ledger guarantees", () => {
  it("preserves the final Admin under concurrent demotions", async () => {
    expect((await updateMemberRoleAction(fixture.houseA.id, fixture.bobMember.id, "ADMIN")).success).toBe(true);
    const results = await Promise.all([fixture.aliceMember.id, fixture.bobMember.id].map((id) => updateMemberRoleAction(fixture.houseA.id, id, "MEMBER")));
    expect(results.filter((result) => result.success)).toHaveLength(1);
    expect(await testDb.householdMember.count({ where: { householdId: fixture.houseA.id, isActive: true, role: "ADMIN" } })).toBe(1);
  });

  it("reports only active purchases in the chosen month and preserves voided history", async () => {
    await createTransactionAction(transactionInput(fixture));
    await createTransactionAction({ ...transactionInput(fixture, 50000), date: "2026-10-31" });
    const canceled = await createTransactionAction(transactionInput(fixture, 70000));
    expect((await voidTransactionAction(fixture.houseA.id, canceled.data!.transactionId)).success).toBe(true);
    expect((await voidTransactionAction(fixture.houseA.id, canceled.data!.transactionId)).success).toBe(true);
    const report = await getMonthlyReport(fixture.houseA.id, "2026-11", fixture.category.id);
    expect(report.total).toBe(100000n); expect(report.shared).toBe(100000n); expect(report.count).toBe(1);
    expect(report.byCategory).toEqual([{ name: "Belanja", total: 100000n, count: 1 }]);
    expect(report.byMember.find((member) => member.id === fixture.aliceMember.id)).toMatchObject({ paid: 100000n, responsibility: 50000n });
    expect(await testDb.transactionRevision.count({ where: { transactionId: canceled.data!.transactionId } })).toBe(2);
    expect(await testDb.auditLog.count({ where: { entityId: canceled.data!.transactionId, action: "VOID" } })).toBe(1);
  });

  it("keeps dashboard split totals exact while excluding voided and foreign household expenses", async () => {
    const input = transactionInput(fixture, 120001);
    input.items = [
      { ...input.items[0], name: "Beras", unitPrice: 60001 },
      { ...input.items[0], name: "Shampoo", unitPrice: 40000, splitType: "PERSONAL", assignedMemberId: fixture.bobMember.id },
      { ...input.items[0], name: "Snack", unitPrice: 20000, splitType: "CUSTOM", customAllocations: [
        { memberId: fixture.aliceMember.id, amount: 5000 }, { memberId: fixture.bobMember.id, amount: 15000 },
      ] },
    ];
    const mixed = await createTransactionAction(input);
    expect(mixed.success).toBe(true);
    const canceled = await createTransactionAction(transactionInput(fixture, 70000));
    expect((await voidTransactionAction(fixture.houseA.id, canceled.data!.transactionId)).success).toBe(true);
    const otherMember = fixture.houseB.members.find((member) => member.userId === fixture.alice.id)!;
    expect((await createTransactionAction({
      ...transactionInput(fixture, 90000), householdId: fixture.houseB.id, categoryId: null,
      items: [{ ...input.items[1], unitPrice: 90000, assignedMemberId: otherMember.id }],
      payments: [{ memberId: otherMember.id, amount: 90000 }],
    })).success).toBe(true);

    const dashboard = await getDashboardData(fixture.houseA.id, fixture.alice.id);
    expect(dashboard.splitTotals).toEqual({ shared: 60001n, personal: 40000n, custom: 20000n });
    expect(dashboard.balanceData.report).toMatchObject({ totalHouseholdExpense: 120001n, discrepancy: 0n });
    expect(dashboard.recentTransactions).toHaveLength(2);
    expect(dashboard.recentTransactions.find((transaction) => transaction.id === mixed.data!.transactionId)?._count.items).toBe(3);
    expect(dashboard.recentTransactions.find((transaction) => transaction.id === canceled.data!.transactionId)?.status).toBe("VOIDED");
  });

  it("refreshes dashboard totals and item counts after an edit", async () => {
    const created = await createTransactionAction(transactionInput(fixture, 100001));
    expect((await getDashboardData(fixture.houseA.id, fixture.alice.id)).splitTotals.shared).toBe(100001n);
    const input = transactionInput(fixture, 120001);
    input.items[0] = { ...input.items[0], splitType: "PERSONAL", assignedMemberId: fixture.bobMember.id };
    expect((await updateTransactionAction({ transactionId: created.data!.transactionId, expectedVersion: 1, transaction: input })).success).toBe(true);

    const updated = await getDashboardData(fixture.houseA.id, fixture.alice.id);
    expect(updated.splitTotals).toEqual({ shared: 0n, personal: 120001n, custom: 0n });
    expect(updated.recentTransactions[0]).toMatchObject({ totalAmount: 120001n, _count: { items: 1 } });
    expect(updated.balanceData.report).toMatchObject({ totalHouseholdExpense: 120001n, discrepancy: 0n });
  });

  it("rejects an ordinary member recording another person's payment", async () => {
    identity.userId = fixture.bob.id;
    const request = await createSettlementAction({ householdId: fixture.houseA.id, payerMemberId: fixture.formerMember.id, payeeMemberId: fixture.aliceMember.id, amount: 100 });
    expect(request.success).toBe(false);
    expect(await testDb.settlement.count({ where: { householdId: fixture.houseA.id } })).toBe(0);
  });
  it("commits one transaction, revision and audit for concurrent retries", async () => {
    const input = transactionInput(fixture, 100001);
    const results = await Promise.all([createTransactionAction(input), createTransactionAction(input)]);
    expect(results.map((result) => result.error)).toEqual([undefined, undefined]);
    expect(results[0].data?.transactionId).toBe(results[1].data?.transactionId);
    const id = results[0].data!.transactionId;
    expect(await testDb.transaction.count({ where: { householdId: fixture.houseA.id } })).toBe(1);
    expect(await testDb.transactionRevision.count({ where: { transactionId: id } })).toBe(1);
    expect(await testDb.auditLog.count({ where: { entityId: id, action: "CREATE" } })).toBe(1);
    const report = (await getHouseholdBalanceSummary(fixture.houseA.id)).report;
    expect(report.discrepancy).toBe(0n);
    expect(report.totalPaid).toBe(100001n);
  });

  it("rejects reuse of an idempotency key with different data", async () => {
    const input = transactionInput(fixture);
    expect((await createTransactionAction(input)).success).toBe(true);
    expect((await createTransactionAction({ ...input, title: "Different purchase" })).success).toBe(false);
    expect(await testDb.transaction.count({ where: { householdId: fixture.houseA.id } })).toBe(1);
  });

  it("previews changed balances, preserves the old revision and updates the active projection", async () => {
    const created = await createTransactionAction(transactionInput(fixture));
    const transactionId = created.data!.transactionId;
    const input = transactionInput(fixture, 120000);
    input.items[0] = { ...input.items[0], splitType: "PERSONAL", assignedMemberId: fixture.bobMember.id };
    const preview = await previewTransaction(input, { transactionId, expectedVersion: 1 });
    const alice = preview.members.find((member) => member.memberId === fixture.aliceMember.id)!;
    expect(alice.before).toBe("50000"); expect(alice.after).toBe("120000");
    const changed = await updateTransactionAction({ transactionId, expectedVersion: 1, transaction: input });
    expect(changed.error).toBeUndefined();
    const revisions = await testDb.transactionRevision.findMany({ where: { transactionId }, orderBy: { version: "asc" } });
    expect(revisions).toHaveLength(2);
    expect((revisions[0].snapshot as { totalAmount: string }).totalAmount).toBe("100000");
    expect((revisions[1].snapshot as { totalAmount: string }).totalAmount).toBe("120000");
    expect((await testDb.transaction.findUniqueOrThrow({ where: { id: transactionId } })).version).toBe(2);
    const balance = await getHouseholdBalanceSummary(fixture.houseA.id);
    expect(balance.report.positions.get(fixture.aliceMember.id)?.netBalance).toBe(120000n);
    expect(balance.report.isReconciled).toBe(true);
  });

  it("allows only one edit against a given version", async () => {
    const created = await createTransactionAction(transactionInput(fixture));
    const transactionId = created.data!.transactionId;
    const results = await Promise.all([120000, 140000].map((amount) => updateTransactionAction({ transactionId, expectedVersion: 1, transaction: transactionInput(fixture, amount) })));
    expect(results.filter((result) => result.success)).toHaveLength(1);
    expect(await testDb.transactionRevision.count({ where: { transactionId } })).toBe(2);
    expect(await testDb.auditLog.count({ where: { entityId: transactionId, action: "UPDATE" } })).toBe(1);
  });

  it("resolves a real concurrent confirmation/rejection with one terminal audit", async () => {
    const request = await createSettlementAction({ householdId: fixture.houseA.id, payerMemberId: fixture.bobMember.id, payeeMemberId: fixture.aliceMember.id, amount: 25000, idempotencyKey: randomUUID() });
    const input = { householdId: fixture.houseA.id, settlementId: request.data!.settlementId };
    const results = await Promise.all([confirmSettlementAction(input), rejectSettlementAction(input)]);
    expect(results.filter((result) => result.success)).toHaveLength(1);
    const row = await testDb.settlement.findUniqueOrThrow({ where: { id: input.settlementId } });
    expect(Boolean(row.confirmedAt)).toBe(row.status === "CONFIRMED");
    expect(await testDb.auditLog.count({ where: { entityId: row.id, action: { in: ["CONFIRM_SETTLEMENT", "REJECT_SETTLEMENT"] } } })).toBe(1);
    expect((row.status === "CONFIRMED" ? await confirmSettlementAction(input) : await rejectSettlementAction(input)).success).toBe(true);
  });

  it("deduplicates settlement requests before they enter the pending queue", async () => {
    const input = { householdId: fixture.houseA.id, payerMemberId: fixture.bobMember.id, payeeMemberId: fixture.aliceMember.id, amount: 25000, idempotencyKey: randomUUID() };
    const results = await Promise.all([createSettlementAction(input), createSettlementAction(input)]);
    expect(results.every((result) => result.success)).toBe(true);
    expect(await testDb.settlement.count({ where: { householdId: fixture.houseA.id } })).toBe(1);
  });

  it("retains former member identity and permits Admin-assisted repayment without reactivation", async () => {
    await testDb.householdMember.update({ where: { id: fixture.formerMember.id }, data: { isActive: true } });
    const input = transactionInput(fixture);
    input.items[0] = { ...input.items[0], splitType: "PERSONAL", assignedMemberId: fixture.formerMember.id };
    expect((await createTransactionAction(input)).success).toBe(true);
    expect((await toggleMemberActiveAction(fixture.houseA.id, fixture.formerMember.id, false)).success).toBe(true);
    let balance = await getHouseholdBalanceSummary(fixture.houseA.id);
    expect(balance.enrichedPositions.find((member) => member.memberId === fixture.formerMember.id)).toMatchObject({ name: "Citra", isActive: false, netBalance: -100000n });
    const request = await createSettlementAction({ householdId: fixture.houseA.id, payerMemberId: fixture.formerMember.id, payeeMemberId: fixture.aliceMember.id, amount: 100000 });
    expect(request.error).toBeUndefined();
    expect((await confirmSettlementAction({ householdId: fixture.houseA.id, settlementId: request.data!.settlementId })).success).toBe(true);
    balance = await getHouseholdBalanceSummary(fixture.houseA.id);
    expect(balance.report.positions.get(fixture.formerMember.id)?.netBalance).toBe(0n);
    expect((await testDb.householdMember.findUniqueOrThrow({ where: { id: fixture.formerMember.id } })).isActive).toBe(false);
  });

  it("reads a stable snapshot while another connection commits a transaction", async () => {
    await prisma.$transaction(async (tx) => {
      await tx.transaction.count({ where: { householdId: fixture.houseA.id } });
      expect((await createTransactionAction(transactionInput(fixture))).success).toBe(true);
      expect((await getHouseholdBalanceSummaryInTransaction(tx, fixture.houseA.id)).report.totalHouseholdExpense).toBe(0n);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 15000 });
    expect((await getHouseholdBalanceSummary(fixture.houseA.id)).report.totalHouseholdExpense).toBe(100000n);
  });

  it("preserves exact BigInt balances and settlement statuses in a joined snapshot", async () => {
    const amount = 9007199254740993n;
    await testDb.transaction.create({ data: {
      householdId: fixture.houseA.id, creatorMemberId: fixture.aliceMember.id,
      title: "Exact integer ledger", totalAmount: amount,
      items: { create: {
        name: "Personal expense", quantity: 1, unitPrice: amount, subtotal: amount, splitType: "PERSONAL",
        allocations: { create: { memberId: fixture.bobMember.id, amount } },
      } },
      payments: { create: { memberId: fixture.aliceMember.id, amount } },
    } });
    await testDb.settlement.createMany({ data: [
      { householdId: fixture.houseA.id, payerMemberId: fixture.bobMember.id, payeeMemberId: fixture.aliceMember.id, amount: 1n, status: "CONFIRMED", confirmedAt: new Date() },
      { householdId: fixture.houseA.id, payerMemberId: fixture.bobMember.id, payeeMemberId: fixture.aliceMember.id, amount: 2n, status: "PENDING" },
      { householdId: fixture.houseA.id, payerMemberId: fixture.bobMember.id, payeeMemberId: fixture.aliceMember.id, amount: 3n, status: "REJECTED" },
    ] });

    const balance = await getHouseholdBalanceSummary(fixture.houseA.id, fixture.alice.id);
    expect(balance.report).toMatchObject({ totalHouseholdExpense: amount, totalPaid: amount, totalResponsibility: amount, discrepancy: 0n });
    expect(balance.report.positions.get(fixture.aliceMember.id)).toMatchObject({ totalPaid: amount, totalResponsibility: 0n, settlementsReceived: 1n, netBalance: amount - 1n });
    expect(balance.report.positions.get(fixture.bobMember.id)).toMatchObject({ totalPaid: 0n, totalResponsibility: amount, settlementsSent: 1n, netBalance: 1n - amount });
    expect(balance.enrichedPositions.find((member) => member.memberId === fixture.formerMember.id)).toMatchObject({ name: "Citra", isActive: false, netBalance: 0n });
    expect(balance.enrichedPositions[0].isCurrentUser).toBe(true);
    expect(balance.pendingSettlementsCount).toBe(1);
    expect(balance.simplifiedDebts).toMatchObject([{ fromMemberId: fixture.bobMember.id, toMemberId: fixture.aliceMember.id, amount: amount - 1n }]);
    expect((await getHouseholdBalanceSummary(fixture.houseB.id)).report.totalHouseholdExpense).toBe(0n);
  });

  it("reads its caller's uncommitted ledger and keeps empty households reconciled", async () => {
    const empty = await getHouseholdBalanceSummary(fixture.houseA.id);
    expect(empty.report).toMatchObject({ totalHouseholdExpense: 0n, discrepancy: 0n, isReconciled: true });
    expect(empty.enrichedPositions).toHaveLength(3);
    expect(empty.simplifiedDebts).toEqual([]);
    expect(empty.pendingSettlementsCount).toBe(0);

    await prisma.$transaction(async (tx) => {
      await tx.transaction.create({ data: {
        householdId: fixture.houseA.id, creatorMemberId: fixture.aliceMember.id,
        title: "Uncommitted expense", totalAmount: 101n,
        items: { create: {
          name: "Personal expense", quantity: 1, unitPrice: 101n, subtotal: 101n, splitType: "PERSONAL",
          allocations: { create: { memberId: fixture.bobMember.id, amount: 101n } },
        } },
        payments: { create: { memberId: fixture.aliceMember.id, amount: 101n } },
      } });
      expect((await getHouseholdBalanceSummaryInTransaction(tx, fixture.houseA.id)).report.positions.get(fixture.bobMember.id)?.netBalance).toBe(-101n);
      expect((await getHouseholdBalanceSummary(fixture.houseA.id)).report.totalHouseholdExpense).toBe(0n);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 15000 });
    expect((await getHouseholdBalanceSummary(fixture.houseA.id)).report.totalHouseholdExpense).toBe(101n);
  });

  it("rolls back the request reservation and audit on mutation failure", async () => {
    const key = randomUUID();
    const input = { householdId: fixture.houseA.id, actorUserId: fixture.alice.id, operation: "TEST_ROLLBACK", key, payload: { amount: 1 } };
    await expect(runIdempotentMutation(input, async (tx, id) => {
      await tx.auditLog.create({ data: { householdId: fixture.houseA.id, entityType: "TEST", entityId: id, action: "TEST" } });
      throw new Error("rollback");
    })).rejects.toThrow("rollback");
    expect(await testDb.mutationRequest.count({ where: { householdId: fixture.houseA.id, key } })).toBe(0);
    expect(await testDb.auditLog.count({ where: { householdId: fixture.houseA.id, entityType: "TEST" } })).toBe(0);
  });

  it("stores attachment bytes privately and denies another household", async () => {
    const file = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0])], "struk.png", { type: "image/png" });
    const attachment = await saveAttachment(fixture.houseA.id, file);
    const params = { params: Promise.resolve({ id: attachment.id }) };
    expect((await getAttachment(new Request("http://localhost"), params)).status).toBe(200);
    identity.userId = fixture.outsider.id;
    expect((await getAttachment(new Request("http://localhost"), params)).status).toBe(404);
  });
});
