import { prisma } from "@/lib/db";
import { cachedHouseholdQuery } from "@/lib/cache";
import {
  calculateHouseholdBalances,
  simplifyDebts,
  DomainTransaction,
  DomainSettlement,
  HouseholdBalanceReport,
  SimplifiedDebt,
  MemberBalancePosition,
} from "@/lib/financial-engine";
import { Prisma, SplitType, TransactionStatus, SettlementStatus } from "@prisma/client";

export interface EnrichedMemberPosition extends MemberBalancePosition {
  name: string;
  email?: string | null;
  role: string;
  isCurrentUser: boolean;
  isActive: boolean;
}

export interface EnrichedSimplifiedDebt extends SimplifiedDebt {
  fromMemberName: string;
  toMemberName: string;
  isCurrentUserDebtor: boolean;
  isCurrentUserCreditor: boolean;
}

export interface SplitTotals {
  shared: bigint;
  personal: bigint;
  custom: bigint;
}

export interface HouseholdBalanceData {
  report: HouseholdBalanceReport;
  enrichedPositions: EnrichedMemberPosition[];
  simplifiedDebts: EnrichedSimplifiedDebt[];
  pendingSettlementsCount: number;
  splitTotals: SplitTotals;
}

/**
 * Computes canonical financial ledger balances and simplified debts for a household.
 */
export async function getHouseholdBalanceSummary(
  householdId: string,
  currentUserId?: string
): Promise<HouseholdBalanceData> {
  const rows = await cachedHouseholdQuery(
    ["household-balance-snapshot", householdId],
    householdId,
    () => readBalanceSnapshot(prisma, householdId)
  );
  return buildHouseholdBalanceSummary(householdId, currentUserId, rows);
}

export async function getHouseholdBalanceSummaryInTransaction(
  tx: Prisma.TransactionClient,
  householdId: string,
  currentUserId?: string
): Promise<HouseholdBalanceData> {
  const rows = await readBalanceSnapshot(tx, householdId);
  return buildHouseholdBalanceSummary(householdId, currentUserId, rows);
}

const balanceSnapshotSelect = {
  members: {
    // Departed members retain their identity and all historical obligations.
    select: {
      id: true,
      nickname: true,
      userId: true,
      role: true,
      isActive: true,
      user: { select: { name: true, email: true } },
    },
    orderBy: { joinedAt: "asc" },
  },
  transactions: {
    where: { status: TransactionStatus.CONFIRMED },
    select: {
      id: true,
      householdId: true,
      title: true,
      date: true,
      status: true,
      totalAmount: true,
      items: {
        select: {
          id: true,
          name: true,
          quantity: true,
          unitPrice: true,
          subtotal: true,
          splitType: true,
          allocations: { select: { memberId: true, amount: true } },
        },
      },
      payments: { select: { memberId: true, amount: true } },
    },
  },
  settlements: {
    where: { status: SettlementStatus.CONFIRMED },
    select: {
      id: true,
      householdId: true,
      payerMemberId: true,
      payeeMemberId: true,
      amount: true,
      status: true,
      confirmedAt: true,
    },
  },
  _count: {
    select: { settlements: { where: { status: SettlementStatus.PENDING } } },
  },
} satisfies Prisma.HouseholdSelect;

async function readBalanceSnapshot(
  tx: Prisma.TransactionClient,
  householdId: string
): Promise<BalanceReadRows> {
  // One SELECT gives every relation the same PostgreSQL statement snapshot.
  // Explicit joins prevent separate reads and transaction-control round trips.
  // A caller's transaction still supplies its own isolation and pending writes.
  const household = await tx.household.findUnique({
    relationLoadStrategy: "join",
    where: { id: householdId },
    select: balanceSnapshotSelect,
  });

  return [
    household?.members ?? [],
    household?.transactions ?? [],
    household?.settlements ?? [],
    household?._count.settlements ?? 0,
  ];
}

type BalanceSnapshot = Prisma.HouseholdGetPayload<{ select: typeof balanceSnapshotSelect }>;
type BalanceReadRows = [
  members: BalanceSnapshot["members"],
  transactions: BalanceSnapshot["transactions"],
  settlements: BalanceSnapshot["settlements"],
  pendingCount: number,
];

function buildHouseholdBalanceSummary(
  householdId: string,
  currentUserId: string | undefined,
  [members, dbTransactions, dbConfirmedSettlements, pendingCount]: BalanceReadRows
): HouseholdBalanceData {

  const memberIds = members.map((m) => m.id);
  const memberMap = new Map(
    members.map((m) => [
      m.id,
      {
        name: m.nickname || m.user.name || m.user.email?.split("@")[0] || "Anggota",
        email: m.user.email,
        role: m.role,
        isCurrentUser: m.userId === currentUserId,
        isActive: m.isActive,
      },
    ])
  );

  // Map to pure DomainTransactions and accumulate split totals in a single pass
  const splitTotals: SplitTotals = { shared: 0n, personal: 0n, custom: 0n };
  const domainTransactions: DomainTransaction[] = dbTransactions.map((tx) => ({
    id: tx.id,
    householdId: tx.householdId,
    title: tx.title,
    date: tx.date,
    status: tx.status,
    totalAmount: tx.totalAmount,
    items: tx.items.map((item) => {
      if (item.splitType === SplitType.SHARED) splitTotals.shared += item.subtotal;
      else if (item.splitType === SplitType.PERSONAL) splitTotals.personal += item.subtotal;
      else if (item.splitType === SplitType.CUSTOM) splitTotals.custom += item.subtotal;
      return {
        id: item.id,
        name: item.name,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        subtotal: item.subtotal,
        splitType: item.splitType,
        allocations: item.allocations.map((a) => ({
          memberId: a.memberId,
          amount: a.amount,
        })),
      };
    }),
    payments: tx.payments.map((p) => ({
      memberId: p.memberId,
      amount: p.amount,
    })),
  }));

  const domainSettlements: DomainSettlement[] = dbConfirmedSettlements.map((s) => ({
    id: s.id,
    householdId: s.householdId,
    payerMemberId: s.payerMemberId,
    payeeMemberId: s.payeeMemberId,
    amount: s.amount,
    status: s.status,
    confirmedAt: s.confirmedAt,
  }));

  // 4. Calculate Net Balances via Financial Engine
  const report = calculateHouseholdBalances(
    householdId,
    memberIds,
    domainTransactions,
    domainSettlements
  );

  // 5. Enrich Member Positions with Names & Identity
  const enrichedPositions: EnrichedMemberPosition[] = Array.from(
    report.positions.values()
  ).map((pos) => {
    const meta = memberMap.get(pos.memberId) || {
      name: "Anggota",
      email: null,
      role: "MEMBER",
      isCurrentUser: false,
      isActive: false,
    };

    return {
      ...pos,
      name: meta.name,
      email: meta.email,
      role: meta.role,
      isCurrentUser: meta.isCurrentUser,
      isActive: meta.isActive,
    };
  });

  // Sort: current user first, then creditors descending, then debtors ascending
  enrichedPositions.sort((a, b) => {
    if (a.isCurrentUser) return -1;
    if (b.isCurrentUser) return 1;
    return b.netBalance > a.netBalance ? 1 : b.netBalance < a.netBalance ? -1 : 0;
  });

  // 6. Simplify Pairwise Debts
  const rawDebts = simplifyDebts(report.positions);
  const enrichedDebts: EnrichedSimplifiedDebt[] = rawDebts.map((debt) => {
    const fromMeta = memberMap.get(debt.fromMemberId);
    const toMeta = memberMap.get(debt.toMemberId);

    return {
      ...debt,
      fromMemberName: fromMeta?.name || "Anggota",
      toMemberName: toMeta?.name || "Anggota",
      isCurrentUserDebtor: fromMeta?.isCurrentUser || false,
      isCurrentUserCreditor: toMeta?.isCurrentUser || false,
    };
  });

  return {
    report,
    enrichedPositions,
    simplifiedDebts: enrichedDebts,
    pendingSettlementsCount: pendingCount,
    splitTotals,
  };
}

