"use client";

import type { UseFormRegister } from "react-hook-form";
import type { CreateTransactionInput } from "@/schemas/transaction";
import type { TransactionMember } from "./form-types";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";

export function TransactionPaymentFields({ payments, members, register, remove, append }: {
  payments: { id: string }[]; members: TransactionMember[]; register: UseFormRegister<CreateTransactionInput>; remove: (index: number) => void; append: () => void;
}) {
  return <section className="space-y-4 rounded-lg border border-stone-200 bg-white p-4 sm:p-5">
    <div><h2 className="font-semibold text-stone-900">Siapa yang membayar?</h2><p className="mt-1 text-xs text-stone-500">Catat uang yang benar-benar dibayarkan di kasir, terpisah dari tanggung jawab tiap anggota.</p></div>
    {payments.map((payment, index) => <div key={payment.id} className="grid grid-cols-1 sm:grid-cols-[1fr_180px_auto] gap-3 items-end">
      <div className="space-y-1"><Label htmlFor={`payer-${index}`}>Pembayar {index + 1}</Label><select id={`payer-${index}`} {...register(`payments.${index}.memberId`)} className="h-9 w-full rounded-md border border-stone-300 bg-white px-2 text-sm">{members.map((member) => <option key={member.id} value={member.id}>{member.name}{member.isActive === false ? " (keluar)" : ""}</option>)}</select></div>
      <div className="space-y-1"><Label htmlFor={`payment-${index}`}>Dibayar {index + 1} (Rp)</Label><Input id={`payment-${index}`} type="number" min={0} step={1} {...register(`payments.${index}.amount`, { valueAsNumber: true })} /></div>
      <Button type="button" variant="ghost" size="sm" disabled={payments.length === 1} onClick={() => remove(index)}>Hapus pembayar</Button>
    </div>)}
    <Button type="button" variant="outline" size="sm" onClick={append} disabled={payments.length >= members.filter((member) => member.isActive !== false).length}>Tambah pembayar</Button>
  </section>;
}
