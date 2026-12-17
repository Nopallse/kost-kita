import { attachmentLink } from "@/lib/attachment-links";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { redirect } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatIDR } from "@/lib/utils";
import { SettlementDialog } from "@/components/settlements/settlement-dialog";
import { HandCoins, CheckCircle2, XCircle } from "lucide-react";
import { NavigationLink as Link } from "@/components/layout/dashboard-navigation";
import { SettlementStatus } from "@prisma/client";
import { getHouseholdContext } from "@/lib/active-household";

export default async function SettlementsPage() {
  const session = await auth();

  if (!session?.user?.id) {
    redirect("/login");
  }

  const { activeMembership: membership } = await getHouseholdContext(session.user.id);

  if (!membership) {
    redirect("/dashboard");
  }

  const household = await prisma.household.findUniqueOrThrow({
    relationLoadStrategy: "join",
    where: { id: membership.householdId },
    select: {
      id: true,
      members: {
        select: {
          id: true,
          nickname: true,
          isActive: true,
          user: { select: { name: true, email: true } },
        },
      },
      settlements: {
        where: {
          status: { in: [SettlementStatus.CONFIRMED, SettlementStatus.REJECTED] },
        },
        include: {
          payerMember: {
            include: {
              user: { select: { name: true, email: true } },
            },
          },
          payeeMember: {
            include: {
              user: { select: { name: true, email: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      },
    },
  });

  const historySettlements = household.settlements;

  const memberOptions = household.members.map((m) => ({
    id: m.id,
    name: m.nickname || m.user.name || m.user.email?.split("@")[0] || "Anggota",
    isActive: m.isActive,
  }));

  return (
    <div className="space-y-8">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-stone-200 pb-5">
        <div>
          <div className="flex items-center space-x-2">
            <span className="text-xs uppercase tracking-wider text-stone-500 font-semibold">
              Reimbursement & Pelunasan
            </span>
          </div>
          <h1 className="text-2xl font-semibold text-stone-900 mt-1">
            Riwayat & Pencatatan Pelunasan
          </h1>
          <p className="text-xs text-stone-500 mt-0.5">
            Setiap transfer pelunasan yang dicatat langsung memperbarui saldo buku kas.
          </p>
        </div>

        <div className="flex items-center space-x-2.5">
          <Link href="/balances">
            <Button variant="outline" size="sm" className="text-xs border-stone-300 bg-white">
              Lihat Matriks Saldo
            </Button>
          </Link>

          <SettlementDialog
            householdId={household.id}
            currentMemberId={membership.id}
            members={memberOptions}
            canRecordForOthers={membership.role === "ADMIN"}
            triggerButtonText="Catat Transfer Pelunasan"
          />
        </div>
      </div>

      {/* Settlement History Section */}
      <div className="space-y-3">
        <div>
          <h2 className="text-base font-semibold text-stone-900 flex items-center gap-2">
            <HandCoins className="h-4 w-4 text-stone-700" />
            Riwayat Pelunasan ({historySettlements.length})
          </h2>
          <p className="text-xs text-stone-500">
            Daftar transfer pelunasan antar anggota rumah tangga.
          </p>
        </div>

        {historySettlements.length === 0 ? (
          <Card className="border-stone-200/80 bg-white p-8 text-center shadow-sm">
            <p className="text-xs text-stone-500">
              Belum ada riwayat pelunasan tercatat.
            </p>
          </Card>
        ) : (
          <Card className="border-stone-200/80 bg-white shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-stone-50/80 border-b border-stone-200 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">
                  <tr>
                    <th className="px-5 py-3">Tanggal</th>
                    <th className="px-5 py-3">Pengirim (Debitur)</th>
                    <th className="px-5 py-3">Penerima (Kreditur)</th>
                    <th className="px-5 py-3 text-right">Nominal</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3">Catatan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {historySettlements.map((s) => {
                    const payerName = s.payerMember.nickname || s.payerMember.user.name || "Anggota";
                    const payeeName = s.payeeMember.nickname || s.payeeMember.user.name || "Anggota";
                    const isConfirmed = s.status === SettlementStatus.CONFIRMED;

                    const dateFormatted = new Intl.DateTimeFormat("id-ID", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    }).format(new Date(s.confirmedAt || s.createdAt));

                    return (
                      <tr key={s.id} className="hover:bg-stone-50/50 transition-colors">
                        <td className="px-5 py-3 text-xs text-stone-500 font-mono">
                          {dateFormatted}
                        </td>

                        <td className="px-5 py-3 text-xs font-medium text-stone-900">
                          {payerName}
                        </td>

                        <td className="px-5 py-3 text-xs font-medium text-stone-900">
                          {payeeName}
                        </td>

                        <td className="px-5 py-3 text-right font-mono tabular-nums font-semibold text-xs text-stone-900">
                          {formatIDR(s.amount)}
                        </td>

                        <td className="px-5 py-3">
                          {isConfirmed ? (
                            <Badge variant="shared" className="text-[10px] gap-1 py-0.2">
                              <CheckCircle2 className="h-2.5 w-2.5 text-emerald-700" />
                              Tercatat
                            </Badge>
                          ) : (
                            <Badge variant="destructive" className="text-[10px] gap-1 py-0.2 bg-rose-50 text-rose-800 border-rose-200">
                              <XCircle className="h-2.5 w-2.5" />
                              Ditolak
                            </Badge>
                          )}
                        </td>

                        <td className="px-5 py-3 text-xs text-stone-500 max-w-[200px] truncate">
                          {s.notes || "—"}{attachmentLink(s.proofUrl) && <a href={attachmentLink(s.proofUrl)!} target="_blank" rel="noreferrer" className="ml-2 text-emerald-800 underline">Bukti transfer</a>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
