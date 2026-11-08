import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import { getHouseholdContext } from "@/lib/active-household";
import { getMonthlyReport } from "@/lib/monthly-report";
import { jakartaMonth, monthBounds } from "@/lib/reporting-period";
import { formatIDR } from "@/lib/utils";

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ month?: string; categoryId?: string }> }) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const { activeMembership: membership } = await getHouseholdContext(session.user.id);
  if (!membership) redirect("/dashboard");
  const query = await searchParams;
  const month = query.month || jakartaMonth();
  try { monthBounds(month); } catch { return <p role="alert" className="text-rose-800">Bulan laporan tidak valid. Gunakan format YYYY-MM.</p>; }
  const report = await getMonthlyReport(membership.householdId, month, query.categoryId);
  const exportQuery = new URLSearchParams({ month, status: "CONFIRMED", ...(query.categoryId ? { categoryId: query.categoryId } : {}) });
  return <div className="space-y-6">
    <div className="flex flex-wrap justify-between gap-4 border-b border-stone-200 pb-5"><div><p className="text-xs uppercase tracking-wider text-stone-500">{membership.household.name} · zona waktu Jakarta</p><h1 className="mt-1 text-2xl font-semibold">Laporan bulanan</h1><p className="mt-2 text-xs text-stone-500">Pengeluaran dan kontribusi periode {month}. Saldo utang terkini tersedia di menu Saldo & Utang.</p></div><a href={`/api/export?${exportQuery}`} className="self-center rounded-md bg-emerald-800 px-4 py-2 text-sm text-white">Ekspor bulan ini (.CSV)</a></div>
    <form className="flex flex-wrap items-end gap-3 rounded-lg border border-stone-200 bg-white p-4"><label className="space-y-1 text-xs text-stone-600">Bulan<input type="month" name="month" defaultValue={month} className="block h-10 rounded-md border border-stone-300 px-3 text-sm" /></label><label className="space-y-1 text-xs text-stone-600">Kategori<select name="categoryId" defaultValue={query.categoryId ?? ""} className="block h-10 max-w-full rounded-md border border-stone-300 bg-white px-3 text-sm"><option value="">Semua kategori</option>{report.categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label><button className="h-10 rounded-md bg-stone-900 px-4 text-sm text-white" type="submit">Tampilkan laporan</button></form>
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">{[{ title: "Total pengeluaran", value: formatIDR(report.total) }, { title: "Jumlah transaksi", value: String(report.count) }, { title: "Rata-rata transaksi", value: formatIDR(report.average) }, { title: "Belanja bersama", value: formatIDR(report.shared) }].map((item) => <div key={item.title} className="rounded-lg border border-stone-200 bg-white p-5"><p className="text-xs text-stone-500">{item.title}</p><p className="mt-2 text-xl font-semibold font-mono">{item.value}</p></div>)}</div>
    {report.count === 0 && <p className="rounded-lg border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">Belum ada pengeluaran aktif pada bulan dan kategori ini.</p>}
    <section className="space-y-4 rounded-lg border border-stone-200 bg-white p-5"><h2 className="font-semibold">Pengeluaran per kategori</h2>{report.byCategory.map((category) => <div key={category.name} className="space-y-2"><div className="flex flex-wrap justify-between gap-2 text-sm"><span>{category.name} <span className="text-xs text-stone-500">({category.count} transaksi)</span></span><strong className="font-mono">{formatIDR(category.total)}</strong></div><div className="h-2 overflow-hidden rounded bg-stone-100"><div className="h-full rounded bg-emerald-700" style={{ width: `${report.total ? Number(category.total * 10000n / report.total) / 100 : 0}%` }} /></div></div>)}</section>
    <section className="space-y-3 rounded-lg border border-stone-200 bg-white p-5"><h2 className="font-semibold">Pembayaran dan tanggung jawab bulan ini</h2><p className="text-xs text-stone-500">Pembayaran adalah dana yang dibayar di kasir. Tanggung jawab adalah bagian pengeluaran anggota. Transfer settlement tidak termasuk pengeluaran baru.</p><div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr className="border-b border-stone-200"><th className="py-3 pr-4">Anggota</th><th className="py-3 pr-4">Dibayar</th><th className="py-3">Tanggung jawab</th></tr></thead><tbody>{report.byMember.map((member) => <tr key={member.id} className="border-b border-stone-100 last:border-0"><td className="py-3 pr-4 whitespace-nowrap">{member.name}{!member.isActive && <span className="ml-2 text-xs text-stone-500">Keluar</span>}</td><td className="py-3 pr-4 font-mono whitespace-nowrap">{formatIDR(member.paid)}</td><td className="py-3 font-mono whitespace-nowrap">{formatIDR(member.responsibility)}</td></tr>)}</tbody></table></div><p className="text-xs text-stone-500">Pribadi: {formatIDR(report.personal)} · Kustom: {formatIDR(report.custom)}</p></section>
  </div>;
}
