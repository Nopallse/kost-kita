import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { notFound, redirect } from "next/navigation";
import { getHouseholdContext } from "@/lib/active-household";
import { TransactionForm } from "@/components/transactions/transaction-form";
import { NavigationLink as Link } from "@/components/layout/dashboard-navigation";

export default async function EditTransactionPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const { activeMembership: membership } = await getHouseholdContext(session.user.id);
  if (!membership) redirect("/dashboard");
  const { id } = await params;
  const transaction = await prisma.transaction.findFirst({ where: { id, householdId: membership.householdId }, include: { items: { include: { allocations: true } }, payments: true } });
  if (!transaction) notFound();
  if (transaction.creatorMemberId !== membership.id && membership.role !== "ADMIN") redirect(`/transactions/${id}`);
  if (transaction.status !== "CONFIRMED") return <p role="alert">Transaksi yang dibatalkan tidak dapat diedit.</p>;
  if (transaction.totalAmount > BigInt(Number.MAX_SAFE_INTEGER)) return <p role="alert">Nominal transaksi historis ini melebihi batas formulir. Hubungi pengelola buku kas.</p>;
  const [members, categories] = await Promise.all([
    prisma.householdMember.findMany({ where: { householdId: membership.householdId }, include: { user: { select: { name: true } } } }),
    prisma.category.findMany({ where: { householdId: membership.householdId }, orderBy: { name: "asc" } }),
  ]);
  return <div className="mx-auto max-w-4xl space-y-6"><Link href={`/transactions/${id}`} className="text-xs text-stone-500 underline">Kembali ke detail</Link><div className="space-y-2"><h1 className="text-2xl font-semibold">Edit transaksi</h1><p className="text-sm text-stone-500">Versi {transaction.version}. Versi sebelumnya tetap tersimpan. Periksa perubahan saldo sebelum menyimpan.</p></div>
    <TransactionForm householdId={membership.householdId} currentMemberId={membership.id} categories={categories}
      members={members.map((member) => ({ id: member.id, name: member.nickname || member.user.name || "Anggota", isActive: member.isActive }))}
      edit={{ transactionId: id, expectedVersion: transaction.version }} initial={{ householdId: membership.householdId, title: transaction.title,
        date: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(transaction.date), notes: transaction.notes, categoryId: transaction.categoryId,
        receiptAttachmentId: transaction.receiptUrl?.match(/^\/api\/attachments\/([^/]+)$/)?.[1] ?? undefined,
        items: transaction.items.map((item) => ({ name: item.name, quantity: item.quantity, unitPrice: Number(item.unitPrice), splitType: item.splitType,
          participantMemberIds: item.splitType === "SHARED" ? item.allocations.map((allocation) => allocation.memberId) : [],
          assignedMemberId: item.splitType === "PERSONAL" ? item.allocations[0]?.memberId : membership.id,
          customAllocations: item.splitType === "CUSTOM" ? item.allocations.map((allocation) => ({ memberId: allocation.memberId, amount: Number(allocation.amount) })) : [] })),
        payments: transaction.payments.map((payment) => ({ memberId: payment.memberId, amount: Number(payment.amount) })),
      }} />
  </div>;
}
