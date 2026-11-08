import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import { NavigationLink as Link } from "@/components/layout/dashboard-navigation";
import { getHouseholdContext } from "@/lib/active-household";
import { getHouseholdBalanceSummary } from "@/lib/balance-service";
import { formatIDR, formatNetBalance } from "@/lib/utils";
import { SettlementDialog } from "@/components/settlements/settlement-dialog";

export default async function DeparturesPage() {
  const session = await auth(); if (!session?.user?.id) redirect("/login");
  const { activeMembership: membership } = await getHouseholdContext(session.user.id); if (!membership) redirect("/dashboard");
  const balance = await getHouseholdBalanceSummary(membership.householdId, session.user.id);
  const formerMembers = balance.enrichedPositions.filter((member) => !member.isActive);
  const members = balance.enrichedPositions.map((member) => ({ id: member.memberId, name: member.name, isActive: member.isActive }));
  return <div className="space-y-6"><Link href="/household" className="text-xs text-stone-500 underline">Kembali ke rumah tangga</Link><div className="space-y-2"><h1 className="text-2xl font-semibold">Penyelesaian anggota keluar</h1><p className="text-sm text-stone-600">Identitas dan saldo historis tetap tercatat. Admin dapat mencatat transfer anggota keluar tanpa mengaktifkan kembali keanggotaannya.</p></div>
    {formerMembers.length === 0 && <p className="rounded-lg border border-stone-200 bg-white p-8 text-sm text-stone-500">Belum ada anggota keluar.</p>}
    {formerMembers.map((member) => {
      const debts = balance.simplifiedDebts.filter((debt) => debt.fromMemberId === member.memberId || debt.toMemberId === member.memberId);
      return <section key={member.memberId} className="space-y-4 rounded-lg border border-stone-200 bg-white p-5"><div className="flex flex-wrap justify-between gap-3"><h2 className="font-semibold">{member.name} <span className="ml-2 text-xs font-normal text-stone-500">Anggota keluar</span></h2><span className="font-mono font-semibold">{formatNetBalance(member.netBalance).formatted}</span></div>
        {member.netBalance === 0n ? <p className="text-sm text-emerald-800">Saldo sudah seimbang.</p> : <p className="text-xs text-stone-500">{member.netBalance < 0n ? "Masih memiliki utang yang perlu diselesaikan." : "Masih memiliki piutang yang perlu diterima."}</p>}
        {debts.map((debt) => <div key={`${debt.fromMemberId}-${debt.toMemberId}`} className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-stone-200 bg-stone-50 p-3 text-sm"><span>{debt.fromMemberName} → {debt.toMemberName} · <strong className="font-mono">{formatIDR(debt.amount)}</strong></span>{(membership.role === "ADMIN" || debt.isCurrentUserDebtor) && <SettlementDialog householdId={membership.householdId} currentMemberId={membership.id} members={members} canRecordForOthers={membership.role === "ADMIN"} prefilledPayerId={debt.fromMemberId} prefilledPayeeId={debt.toMemberId} prefilledAmount={Number(debt.amount)} triggerButtonText="Catat pelunasan" />}</div>)}
      </section>;
    })}
    <p className="text-xs text-stone-500">Transfer yang dicatat tetap berstatus pending sampai dikonfirmasi penerima atau Admin. Riwayat pencatat dan keputusan tersimpan dalam audit.</p>
  </div>;
}
