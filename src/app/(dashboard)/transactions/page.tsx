import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { redirect } from "next/navigation";
import { NavigationLink as Link } from "@/components/layout/dashboard-navigation";
import { getHouseholdContext } from "@/lib/active-household";
import { formatIDR } from "@/lib/utils";
import { transactionFiltersSchema, transactionWhere } from "@/schemas/transaction-filters";

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const { activeMembership: membership } = await getHouseholdContext(session.user.id);
  if (!membership) redirect("/dashboard");
  const params = await searchParams;
  const raw = Object.fromEntries(Object.entries(params).map(([key, value]) => [key, Array.isArray(value) ? value[0] : value]));
  const parsed = transactionFiltersSchema.safeParse(raw);
  const filters = parsed.success ? parsed.data : transactionFiltersSchema.parse({});
  const where = parsed.success
    ? transactionWhere(membership.householdId, filters)
    : { householdId: membership.householdId, id: "invalid-filter" };
  // Rows, filtered count, and options share one PostgreSQL statement snapshot.
  const { transactions, _count, categories, members } = await prisma.household.findUniqueOrThrow({
    relationLoadStrategy: "join",
    where: { id: membership.householdId },
    select: {
      transactions: {
        where,
        include: { category: true, _count: { select: { items: true } }, payments: { include: { member: { include: { user: { select: { name: true } } } } } } },
        orderBy: [{ date: "desc" }, { id: "desc" }],
        skip: (filters.page - 1) * 20,
        take: 20,
      },
      _count: { select: { transactions: { where } } },
      categories: { orderBy: { name: "asc" } },
      members: { include: { user: { select: { name: true } } } },
    },
  });
  const count = _count.transactions;
  const pageLink = (page: number) => { const query = new URLSearchParams(); for (const [key, value] of Object.entries(raw)) if (value && key !== "page") query.set(key, value); query.set("page", String(page)); return `/transactions?${query}`; };
  const inputClass = "h-10 w-full rounded-md border border-stone-300 bg-white px-3 text-sm";
  return <div className="space-y-6">
    <div className="flex flex-wrap justify-between gap-3 border-b border-stone-200 pb-5"><div><p className="text-xs uppercase tracking-wider text-stone-500">Buku kas · {membership.household.name}</p><h1 className="mt-1 text-2xl font-semibold">Riwayat transaksi</h1></div><Link href="/transactions/new" className="self-center rounded-md bg-emerald-800 px-4 py-2 text-sm text-white">Catat pengeluaran baru</Link></div>
    <form className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 rounded-lg border border-stone-200 bg-white p-4" aria-label="Filter transaksi">
      <label className="space-y-1 text-xs text-stone-600">Cari transaksi atau item<input name="q" defaultValue={raw.q} className={inputClass} placeholder="Judul, barang, atau catatan" /></label>
      <label className="space-y-1 text-xs text-stone-600">Dari tanggal<input name="from" type="date" defaultValue={raw.from} className={inputClass} /></label>
      <label className="space-y-1 text-xs text-stone-600">Sampai tanggal<input name="to" type="date" defaultValue={raw.to} className={inputClass} /></label>
      <label className="space-y-1 text-xs text-stone-600">Kategori<select name="categoryId" defaultValue={filters.categoryId} className={inputClass}><option value="">Semua kategori</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
      <label className="space-y-1 text-xs text-stone-600">Anggota<select name="memberId" defaultValue={filters.memberId} className={inputClass}><option value="">Semua anggota</option>{members.map((member) => <option key={member.id} value={member.id}>{member.nickname || member.user.name}{member.isActive ? "" : " (keluar)"}</option>)}</select></label>
      <label className="space-y-1 text-xs text-stone-600">Tipe pembagian<select name="splitType" defaultValue={filters.splitType} className={inputClass}><option value="ALL">Semua tipe</option><option value="SHARED">Bersama</option><option value="PERSONAL">Pribadi</option><option value="CUSTOM">Kustom</option></select></label>
      <label className="space-y-1 text-xs text-stone-600">Status<select name="status" defaultValue={filters.status} className={inputClass}><option value="ALL">Semua status</option><option value="CONFIRMED">Aktif</option><option value="VOIDED">Dibatalkan</option></select></label>
      <div className="flex items-end gap-3"><button type="submit" className="h-10 rounded-md bg-stone-900 px-4 text-sm text-white">Terapkan filter</button><Link href="/transactions" className="py-3 text-xs text-stone-500 underline">Reset</Link></div>
    </form>
    {!parsed.success && <p role="alert" className="rounded border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{parsed.error.issues[0]?.message}</p>}
    {transactions.length === 0 ? <div className="rounded-lg border border-stone-200 bg-white p-10 text-center"><h2 className="font-semibold">Tidak ada transaksi yang cocok</h2><p className="mt-2 text-sm text-stone-500">Ubah filter atau catat pengeluaran pertama.</p></div> : <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white"><table className="w-full text-left text-sm"><thead className="border-b border-stone-200 bg-stone-50 text-xs text-stone-500"><tr>{["Tanggal & transaksi", "Kategori", "Pembayar", "Total", "Status", "Detail"].map((label) => <th key={label} className="p-4 whitespace-nowrap">{label}</th>)}</tr></thead><tbody>{transactions.map((transaction) => <tr key={transaction.id} className="border-b border-stone-100 last:border-0"><td className="p-4"><p className={transaction.status === "VOIDED" ? "line-through text-stone-400" : "font-medium"}>{transaction.title}</p><p className="mt-1 text-xs text-stone-500">{new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" }).format(transaction.date)} · {transaction._count.items} item</p></td><td className="p-4 text-xs">{transaction.category?.name || "Tanpa kategori"}</td><td className="p-4 text-xs">{transaction.payments.map((payment) => payment.member.nickname || payment.member.user.name).join(", ")}</td><td className="p-4 font-mono whitespace-nowrap">{formatIDR(transaction.totalAmount)}</td><td className="p-4 text-xs">{transaction.status === "VOIDED" ? "Dibatalkan" : "Aktif"}</td><td className="p-4"><Link className="text-emerald-800 underline" href={`/transactions/${transaction.id}`}>Lihat detail</Link></td></tr>)}</tbody></table></div>}
    <div className="flex flex-wrap justify-between gap-3 text-xs text-stone-500"><p>{count} transaksi · halaman {filters.page} dari {Math.max(1, Math.ceil(count / 20))}</p><nav aria-label="Halaman transaksi" className="flex gap-4">{filters.page > 1 && <Link href={pageLink(filters.page - 1)} className="underline">Sebelumnya</Link>}{filters.page * 20 < count && <Link href={pageLink(filters.page + 1)} className="underline">Berikutnya</Link>}</nav></div>
  </div>;
}
