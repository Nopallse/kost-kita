import type { TransactionPreview } from "@/lib/transaction-service";
import { formatIDR, formatNetBalance } from "@/lib/utils";

export function TransactionReview({ preview }: { preview: TransactionPreview }) {
  return <section className="space-y-3 rounded-lg border border-emerald-200 bg-emerald-50/40 p-4" aria-label="Pratinjau saldo">
    <h2 className="font-semibold text-emerald-950">Periksa pembagian dan perubahan saldo</h2>
    <p className="text-xs text-stone-600">Dihitung di server. Saldo positif berarti piutang; saldo negatif berarti utang. Saldo aktual diperbarui saat transaksi disimpan.</p>
    <div className="overflow-x-auto"><table className="w-full text-xs text-left"><thead><tr className="border-b border-emerald-200">{["Anggota", "Dibayar", "Tanggung jawab", "Saldo sebelum", "Saldo setelah"].map((heading) => <th key={heading} className="whitespace-nowrap p-2">{heading}</th>)}</tr></thead><tbody>{preview.members.map((member) => <tr key={member.memberId} className="border-b border-emerald-100 last:border-0"><td className="p-2 whitespace-nowrap">{member.name}</td><td className="p-2 whitespace-nowrap font-mono">{formatIDR(BigInt(member.paid))}</td><td className="p-2 whitespace-nowrap font-mono">{formatIDR(BigInt(member.responsibility))}</td><td className="p-2 whitespace-nowrap font-mono">{formatNetBalance(BigInt(member.before)).formatted}</td><td className="p-2 whitespace-nowrap font-mono font-semibold">{formatNetBalance(BigInt(member.after)).formatted}</td></tr>)}</tbody></table></div>
  </section>;
}
