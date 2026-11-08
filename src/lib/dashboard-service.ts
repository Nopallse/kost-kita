import { SplitType, TransactionStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getHouseholdBalanceSummary } from "@/lib/balance-service";

/** Called after resolving the user's authorized household context. */
export async function getDashboardData(householdId: string, userId: string) {
  const [balanceData, recentTransactions, itemTotals] = await Promise.all([
    // Canonical balances read one consistent PostgreSQL statement snapshot.
    getHouseholdBalanceSummary(householdId, userId),
    prisma.transaction.findMany({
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
    }),
    prisma.transactionItem.groupBy({
      by: ["splitType"],
      where: {
        transaction: { householdId, status: TransactionStatus.CONFIRMED },
      },
      _sum: { subtotal: true },
    }),
  ]);

  const splitTotals = { shared: 0n, personal: 0n, custom: 0n };
  for (const item of itemTotals) {
    const subtotal = item._sum.subtotal ?? 0n;
    if (item.splitType === SplitType.SHARED) splitTotals.shared += subtotal;
    else if (item.splitType === SplitType.PERSONAL) splitTotals.personal += subtotal;
    else if (item.splitType === SplitType.CUSTOM) splitTotals.custom += subtotal;
  }

  return { balanceData, recentTransactions, splitTotals };
}
