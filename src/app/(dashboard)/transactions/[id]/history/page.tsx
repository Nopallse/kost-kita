import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getHouseholdContext } from "@/lib/active-household";
import { formatIDR } from "@/lib/utils";
import { notFound, redirect } from "next/navigation";
import { NavigationLink as Link } from "@/components/layout/dashboard-navigation";
import { z } from "zod";

const money = z.string().regex(/^\d+$/);
const snapshotSchema = z.object({ title: z.string(), totalAmount: money, date: z.string(), notes: z.string().nullish(),
  status: z.enum(["CONFIRMED", "VOIDED"]).optional(),
  items: z.array(z.object({ name: z.string(), quantity: z.number(), unitPrice: money, subtotal: money,
    allocations: z.array(z.object({ memberId: z.string(), amount: money })) })), payments: z.array(z.object({ memberId: z.string(), amount: money })) });

export default async function TransactionHistoryPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth(); if (!session?.user?.id) redirect("/login");
  const { activeMembership: membership } = await getHouseholdContext(session.user.id); if (!membership) redirect("/dashboard");
  const { id } = await params;
  const transaction = await prisma.transaction.findFirst({ where: { id, householdId: membership.householdId } });
  if (!transaction) notFound();
  const [revisions, members] = await Promise.all([
    prisma.transactionRevision.findMany({ where: { transactionId: id, householdId: membership.householdId }, orderBy: { version: "desc" } }),
    prisma.householdMember.findMany({ where: { householdId: membership.householdId }, include: { user: { select: { name: true } } } }),
  ]);
  const names = new Map(members.map((member) => [member.id, member.nickname || member.user.name || "Anggota"]));
  return <div className="mx-auto max-w-4xl space-y-5"><Link href={`/transactions/${id}`} className="text-xs text-stone-500 underline">Kembali ke transaksi</Link><h1 className="text-2xl font-semibold">Riwayat versi transaksi</h1><p className="text-sm text-stone-500">Setiap versi menyimpan rincian pembelian, pembayaran, dan tanggung jawab pada saat perubahan disimpan.</p>
    {revisions.length === 0 && <p className="rounded-lg border border-stone-200 bg-white p-6 text-sm">Transaksi ini dibuat sebelum fitur versi. Versi awal akan diarsipkan saat perubahan pertama disimpan.</p>}
    {revisions.map((revision) => {
      const parsed = snapshotSchema.safeParse(revision.snapshot);
      if (!parsed.success) return <p key={revision.id} role="alert">Versi {revision.version} tidak dapat ditampilkan. Riwayat tetap tersimpan.</p>;
      const snapshot = parsed.data;
      return <details key={revision.id} className="rounded-lg border border-stone-200 bg-white p-5"><summary className="cursor-pointer text-sm font-semibold">Versi {revision.version} · {snapshot.title} · {formatIDR(BigInt(snapshot.totalAmount))}{snapshot.status === "VOIDED" && <span className="ml-2 text-rose-800">Dibatalkan</span>}</summary><div className="mt-4 space-y-4 text-sm"><p className="text-xs text-stone-500">Disimpan {new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(revision.createdAt)}</p>{snapshot.notes && <p>{snapshot.notes}</p>}<div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr className="border-b"><th className="p-2">Item</th><th className="p-2">Subtotal</th><th className="p-2">Tanggung jawab</th></tr></thead><tbody>{snapshot.items.map((item, index) => <tr key={index} className="border-b border-stone-100"><td className="p-2">{item.name} ({item.quantity}×)</td><td className="p-2 whitespace-nowrap font-mono">{formatIDR(BigInt(item.subtotal))}</td><td className="p-2">{item.allocations.map((allocation) => `${names.get(allocation.memberId) || "Anggota historis"}: ${formatIDR(BigInt(allocation.amount))}`).join(", ")}</td></tr>)}</tbody></table></div><p><strong>Pembayaran:</strong> {snapshot.payments.map((payment) => `${names.get(payment.memberId) || "Anggota historis"}: ${formatIDR(BigInt(payment.amount))}`).join(", ")}</p></div></details>;
    })}
  </div>;
}
