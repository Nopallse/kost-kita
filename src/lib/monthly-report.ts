import { prisma } from "@/lib/db";
import { cachedHouseholdQuery } from "@/lib/cache";
import { monthBounds } from "@/lib/reporting-period";

export async function getMonthlyReport(householdId: string, month: string, categoryId?: string) {
  return cachedHouseholdQuery(
    ["household-monthly-report", householdId, month, categoryId ?? "all"],
    householdId,
    () => computeMonthlyReport(householdId, month, categoryId)
  );
}

async function computeMonthlyReport(householdId: string, month: string, categoryId?: string) {
  const period = monthBounds(month);
  const { transactions, members, categories } = await prisma.household.findUniqueOrThrow({
    relationLoadStrategy: "join",
    where: { id: householdId },
    select: {
      transactions: {
        where: { status: "CONFIRMED", date: period, ...(categoryId ? { categoryId } : {}) },
        include: { category: true, items: { include: { allocations: true } }, payments: true },
      },
      members: { include: { user: { select: { name: true } } } },
      categories: { orderBy: { name: "asc" } },
    },
  });
  let total = 0n; let shared = 0n; let personal = 0n; let custom = 0n;
  const byCategory = new Map<string, { name: string; total: bigint; count: number }>();
  const byMember = new Map(members.map((member) => [member.id, { id: member.id, name: member.nickname || member.user.name || "Anggota", isActive: member.isActive, paid: 0n, responsibility: 0n }]));
  for (const transaction of transactions) {
    total += transaction.totalAmount;
    const key = transaction.categoryId ?? "uncategorized";
    const entry = byCategory.get(key) ?? { name: transaction.category?.name || "Tanpa kategori", total: 0n, count: 0 };
    entry.total += transaction.totalAmount; entry.count++; byCategory.set(key, entry);
    for (const payment of transaction.payments) { const member = byMember.get(payment.memberId); if (member) member.paid += payment.amount; }
    for (const item of transaction.items) {
      if (item.splitType === "SHARED") shared += item.subtotal;
      else if (item.splitType === "PERSONAL") personal += item.subtotal;
      else custom += item.subtotal;
      for (const allocation of item.allocations) { const member = byMember.get(allocation.memberId); if (member) member.responsibility += allocation.amount; }
    }
  }
  return { month, categories, total, shared, personal, custom, count: transactions.length,
    average: transactions.length ? total / BigInt(transactions.length) : 0n,
    byCategory: [...byCategory.values()].sort((a, b) => a.total > b.total ? -1 : a.total < b.total ? 1 : a.name.localeCompare(b.name)),
    byMember: [...byMember.values()].filter((member) => member.isActive || member.paid !== 0n || member.responsibility !== 0n) };
}
