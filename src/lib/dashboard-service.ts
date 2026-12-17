import { prisma } from "@/lib/db";
import { cachedHouseholdQuery } from "@/lib/cache";
import { getHouseholdBalanceSummary } from "@/lib/balance-service";

/** Called after resolving the user's authorized household context. */
export async function getDashboardData(householdId: string, userId: string) {
  const [balanceData, recentTransactions] = await Promise.all([
    // Canonical balances read one consistent PostgreSQL statement snapshot.
    getHouseholdBalanceSummary(householdId, userId),
    cachedHouseholdQuery(
      ["household-recent-transactions", householdId],
      householdId,
      () =>
        prisma.transaction.findMany({
          relationLoadStrategy: "join",
          where: { householdId },
          select: {
            id: true,
            title: true,
            date: true,
            status: true,
            totalAmount: true,
            creator: {
              select: { nickname: true, user: { select: { name: true } } },
            },
            _count: { select: { items: true } },
          },
          orderBy: { date: "desc" },
          take: 5,
        })
    ),
  ]);

  return { balanceData, recentTransactions, splitTotals: balanceData.splitTotals };
}
