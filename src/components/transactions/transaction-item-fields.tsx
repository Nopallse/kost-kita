"use client";

import type { UseFormRegister, UseFormSetValue, UseFormWatch } from "react-hook-form";
import type { CreateTransactionInput } from "@/schemas/transaction";
import type { TransactionMember } from "./form-types";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";

export function TransactionItemFields({ index, register, watch, setValue, members, onRemove, canRemove }: {
  index: number; register: UseFormRegister<CreateTransactionInput>; watch: UseFormWatch<CreateTransactionInput>;
  setValue: UseFormSetValue<CreateTransactionInput>; members: TransactionMember[]; onRemove: () => void; canRemove: boolean;
}) {
  const item = watch(`items.${index}`);
  const prefix = `item-${index}`;
  return <fieldset className="space-y-4 rounded-lg border border-stone-200 bg-white p-4 sm:p-5">
    <legend className="px-2 text-xs font-semibold text-stone-600">Item {index + 1}</legend>
    <div className="grid grid-cols-1 sm:grid-cols-[1fr_80px_150px] gap-3">
      <div className="space-y-1"><Label htmlFor={`${prefix}-name`}>Nama item {index + 1}</Label><Input id={`${prefix}-name`} {...register(`items.${index}.name`)} placeholder="Contoh: Beras 5 kg" /></div>
      <div className="space-y-1"><Label htmlFor={`${prefix}-quantity`}>Jumlah {index + 1}</Label><Input id={`${prefix}-quantity`} type="number" min={1} step={1} {...register(`items.${index}.quantity`, { valueAsNumber: true })} /></div>
      <div className="space-y-1"><Label htmlFor={`${prefix}-price`}>Harga satuan {index + 1} (Rp)</Label><Input id={`${prefix}-price`} type="number" min={0} step={1} {...register(`items.${index}.unitPrice`, { valueAsNumber: true })} /></div>
    </div>
    <div className="space-y-1"><Label htmlFor={`${prefix}-split`}>Pembagian item {index + 1}</Label><select id={`${prefix}-split`} {...register(`items.${index}.splitType`)} className="w-full rounded-md border border-stone-300 bg-white p-2 text-sm"><option value="SHARED">Bersama · dibagi rata</option><option value="PERSONAL">Pribadi · satu anggota</option><option value="CUSTOM">Kustom · nominal per anggota</option></select></div>
    {item?.splitType === "SHARED" && <div className="space-y-2"><p className="text-xs text-stone-500">Pilih siapa yang bertanggung jawab atas item ini.</p><div className="flex flex-wrap gap-2">{members.map((member) => <label key={member.id} className="flex items-center gap-2 rounded-md border border-stone-200 px-3 py-2 text-xs"><input type="checkbox" checked={item.participantMemberIds?.includes(member.id) ?? false} disabled={member.isActive === false && !item.participantMemberIds?.includes(member.id)} onChange={(event) => setValue(`items.${index}.participantMemberIds`, event.target.checked ? [...(item.participantMemberIds || []), member.id] : item.participantMemberIds.filter((id) => id !== member.id), { shouldDirty: true })} />{member.name}{member.isActive === false ? " (keluar)" : ""}</label>)}</div></div>}
    {item?.splitType === "PERSONAL" && <div className="space-y-1"><Label htmlFor={`${prefix}-personal`}>Penanggung jawab item {index + 1}</Label><select id={`${prefix}-personal`} {...register(`items.${index}.assignedMemberId`)} className="w-full rounded-md border border-stone-300 bg-white p-2 text-sm">{members.map((member) => <option key={member.id} value={member.id} disabled={member.isActive === false && item.assignedMemberId !== member.id}>{member.name}{member.isActive === false ? " (keluar)" : ""}</option>)}</select></div>}
    {item?.splitType === "CUSTOM" && <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{members.map((member, memberIndex) => <div key={member.id} className="space-y-1"><input type="hidden" {...register(`items.${index}.customAllocations.${memberIndex}.memberId`)} value={member.id} /><Label htmlFor={`${prefix}-custom-${memberIndex}`}>{member.name}</Label><Input id={`${prefix}-custom-${memberIndex}`} type="number" min={0} step={1} {...register(`items.${index}.customAllocations.${memberIndex}.amount`, { valueAsNumber: true })} /></div>)}</div>}
    <div className="flex justify-end"><Button type="button" variant="ghost" size="sm" disabled={!canRemove} onClick={onRemove}>Hapus item {index + 1}</Button></div>
  </fieldset>;
}
