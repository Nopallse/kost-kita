import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import type { CreateTransactionInput } from "../../src/schemas/transaction";

const url = process.env.TEST_DATABASE_URL;
if (!url || !/^\/kostkita_test(?:_[a-z0-9_]+)?$/.test(new URL(url).pathname) || !["127.0.0.1", "localhost", "postgres"].includes(new URL(url).hostname)) throw new Error("An isolated local TEST_DATABASE_URL is required");
export const testDb = new PrismaClient({ datasources: { db: { url } } });
export const TEST_PASSWORD = "KostKita-Test-Password-2026";

export async function seedHouseholds() {
  const suffix = randomUUID();
  const password = await bcrypt.hash(TEST_PASSWORD, 4);
  const alice = await testDb.user.create({ data: { email: `alice-${suffix}@kostkita.test`, name: "Alice", password } });
  const bob = await testDb.user.create({ data: { email: `bob-${suffix}@kostkita.test`, name: "Budi", password } });
  const former = await testDb.user.create({ data: { email: `former-${suffix}@kostkita.test`, name: "Citra", password } });
  const outsider = await testDb.user.create({ data: { email: `other-${suffix}@kostkita.test`, name: "Deni", password } });
  const houseA = await testDb.household.create({ data: { name: `Kost A ${suffix.slice(0, 6)}`, members: { create: [
    { userId: alice.id, role: "ADMIN" }, { userId: bob.id, role: "MEMBER" }, { userId: former.id, role: "MEMBER", isActive: false },
  ] } }, include: { members: true } });
  const houseB = await testDb.household.create({ data: { name: `Kost B ${suffix.slice(0, 6)}`, members: { create: [{ userId: alice.id, role: "ADMIN" }, { userId: outsider.id, role: "MEMBER" }] } }, include: { members: true } });
  const aliceMember = houseA.members.find((member) => member.userId === alice.id)!;
  const bobMember = houseA.members.find((member) => member.userId === bob.id)!;
  const formerMember = houseA.members.find((member) => member.userId === former.id)!;
  const outsiderMember = houseB.members.find((member) => member.userId === outsider.id)!;
  const category = await testDb.category.create({ data: { householdId: houseA.id, name: "Belanja" } });
  return { alice, bob, former, outsider, houseA, houseB, aliceMember, bobMember, formerMember, outsiderMember, category };
}

export function transactionInput(fixture: Awaited<ReturnType<typeof seedHouseholds>>, amount = 100000): CreateTransactionInput {
  return { householdId: fixture.houseA.id, title: "Belanja beras", date: "2026-11-07", categoryId: fixture.category.id, idempotencyKey: randomUUID(),
    items: [{ name: "Beras", quantity: 1, unitPrice: amount, splitType: "SHARED", participantMemberIds: [fixture.aliceMember.id, fixture.bobMember.id], customAllocations: [] }],
    payments: [{ memberId: fixture.aliceMember.id, amount }] };
}
