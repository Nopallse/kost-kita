"use client";

import { useEffect, useRef, useState } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { createTransactionAction, previewTransactionAction, updateTransactionAction } from "@/actions/transactions";
import { createCategoryAction } from "@/actions/categories";
import { createTransactionSchema, type CreateTransactionInput } from "@/schemas/transaction";
import type { TransactionPreview } from "@/lib/transaction-service";
import type { TransactionDraftState } from "@/actions/draft-adjuster";
import { draftTotals } from "@/lib/financial-engine/draft-totals";
import { formatIDR } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TransactionAssistant } from "./transaction-assistant";
import { AttachmentUpload } from "./attachment-upload";
import { TransactionItemFields } from "./transaction-item-fields";
import { TransactionPaymentFields } from "./transaction-payment-fields";
import { TransactionReview } from "./transaction-review";
import type { TransactionFormProps } from "./form-types";

export function TransactionForm({ householdId, currentMemberId, members, categories = [], initial, edit }: TransactionFormProps) {
  const router = useRouter();
  const newItem = () => ({ name: "", quantity: 1, unitPrice: 0, splitType: "SHARED" as const,
    participantMemberIds: members.filter((member) => member.isActive !== false).map((member) => member.id), assignedMemberId: currentMemberId,
    customAllocations: members.map((member) => ({ memberId: member.id, amount: 0 })) });
  const form = useForm<CreateTransactionInput>({ resolver: zodResolver(createTransactionSchema), defaultValues: {
    householdId, title: initial?.title ?? "", date: initial?.date ?? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date()),
    notes: initial?.notes ?? "", categoryId: initial?.categoryId ?? "", receiptAttachmentId: initial?.receiptAttachmentId ?? null,
    items: initial?.items.map((item) => ({ ...item, customAllocations: members.map((member) => ({ memberId: member.id, amount: item.customAllocations.find((allocation) => allocation.memberId === member.id)?.amount ?? 0 })) })) ?? [newItem()],
    payments: initial?.payments ?? [{ memberId: currentMemberId, amount: 0 }],
  } });
  const { register, control, watch, setValue, setFocus, handleSubmit, formState: { errors, isSubmitting } } = form;
  const itemFields = useFieldArray({ control, name: "items" });
  const paymentFields = useFieldArray({ control, name: "payments" });
  const values = useWatch({ control });
  const totals = draftTotals(values.items as CreateTransactionInput["items"] ?? [], values.payments as CreateTransactionInput["payments"] ?? []);
  const totalString = totals.itemsTotal.toString();
  const [autoPayment, setAutoPayment] = useState(!initial);
  const [preview, setPreview] = useState<{ data: TransactionPreview; fingerprint: string } | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [uploadCount, setUploadCount] = useState(0);
  const attachmentBusy = (busy: boolean) => setUploadCount((count) => Math.max(0, count + (busy ? 1 : -1)));
  const [error, setError] = useState<string | null>(null);
  const [categoryOptions, setCategoryOptions] = useState(categories);
  const [categoryName, setCategoryName] = useState("");
  const [addingCategory, setAddingCategory] = useState(false);
  const request = useRef<{ fingerprint: string; key: string } | null>(null);
  const fingerprint = JSON.stringify(form.getValues());
  const hasCurrentPreview = preview?.fingerprint === fingerprint;
  useEffect(() => {
    if (autoPayment && paymentFields.fields.length === 1 && BigInt(totalString) <= BigInt(Number.MAX_SAFE_INTEGER)) setValue("payments.0.amount", Number(totalString));
  }, [totalString, autoPayment, paymentFields.fields.length, setValue]);

  const applyDraft = (draft: TransactionDraftState) => {
    setValue("title", draft.title); setValue("date", draft.date); setValue("notes", draft.notes || "");
    itemFields.replace(draft.items.map((item) => ({ ...item, customAllocations: members.map((member) => ({ memberId: member.id, amount: item.customAllocations?.find((allocation) => allocation.memberId === member.id)?.amount ?? 0 })) })));
    paymentFields.replace(draft.payments); setAutoPayment(false); setPreview(null);
  };
  const currentDraft: TransactionDraftState = {
    title: values.title ?? "", date: String(values.date ?? ""), notes: values.notes,
    items: (values.items ?? []).map((item) => ({ name: item.name ?? "", quantity: item.quantity ?? 1, unitPrice: item.unitPrice ?? 0,
      splitType: item.splitType ?? "SHARED", participantMemberIds: (item.participantMemberIds ?? []) as string[], assignedMemberId: item.assignedMemberId ?? currentMemberId,
      customAllocations: (item.customAllocations ?? []) as { memberId: string; amount: number }[] })),
    payments: (values.payments ?? []) as { memberId: string; amount: number }[],
  };
  const inspect = handleSubmit(async (data) => {
    setError(null); setReviewing(true);
    const submittedFingerprint = JSON.stringify(form.getValues());
    try {
      const response = await previewTransactionAction(data, edit);
      if (!response.success || !response.data) throw new Error(response.error || "Gagal memeriksa transaksi");
      setPreview({ data: response.data, fingerprint: submittedFingerprint });
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Gagal memeriksa transaksi"); }
    finally { setReviewing(false); }
  });
  const save = handleSubmit(async (data) => {
    setError(null);
    if (uploadCount > 0) { setError("Tunggu sampai lampiran selesai diproses sebelum menyimpan."); return; }
    if (!hasCurrentPreview) { setError("Periksa kembali pembagian dan saldo sebelum menyimpan."); return; }
    const bodyFingerprint = JSON.stringify(data);
    if (request.current?.fingerprint !== bodyFingerprint) request.current = { fingerprint: bodyFingerprint, key: crypto.randomUUID() };
    try {
      const payload = { ...data, idempotencyKey: request.current.key };
      const result = edit ? await updateTransactionAction({ ...edit, transaction: payload }) : await createTransactionAction(payload);
      if (!result.success || !result.data) throw new Error(result.error || "Gagal menyimpan transaksi");
      // The action already revalidates the ledger and detail. A simultaneous
      // refresh can cancel the navigation back to detail on mobile.
      router.push(`/transactions/${result.data.transactionId}`);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Gagal menyimpan transaksi"); }
  });

  return <form onSubmit={save}><fieldset disabled={isSubmitting || reviewing || uploadCount > 0} className="min-w-0 space-y-6">
    <TransactionAssistant householdId={householdId} currentMemberId={currentMemberId} members={members} currentDraft={currentDraft}
      disabled={isSubmitting || reviewing || uploadCount > 0} onBusyChange={attachmentBusy} onViewDetails={() => setFocus("title")}
      onDraftAdjusted={applyDraft} onAttachmentUploaded={(id) => setValue("receiptAttachmentId", id)}
      onAttachmentRemoved={(id) => { if (form.getValues("receiptAttachmentId") === id) setValue("receiptAttachmentId", null); }} onReceiptScanned={(receipt) => {
      applyDraft({ title: receipt.suggestedTitle, date: receipt.date || String(form.getValues("date")), notes: receipt.notes,
        items: receipt.items.map((item) => ({ ...newItem(), name: item.name, quantity: item.quantity, unitPrice: item.unitPrice })),
        payments: [{ memberId: currentMemberId, amount: receipt.totalAmount }] });
      setValue("receiptTotal", receipt.totalAmount); setValue("receiptDifferenceReason", "");
    }} />
    <section className="space-y-4 rounded-lg border border-stone-200 bg-white p-4 sm:p-5">
      <h2 className="font-semibold text-stone-900">Informasi transaksi</h2>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3"><div className="sm:col-span-2 space-y-1"><Label htmlFor="transaction-title">Judul transaksi</Label><Input id="transaction-title" {...register("title")} placeholder="Contoh: Belanja mingguan" /></div><div className="space-y-1"><Label htmlFor="transaction-date">Tanggal transaksi</Label><Input id="transaction-date" type="date" {...register("date")} /></div></div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3"><div className="space-y-1"><Label htmlFor="transaction-category">Kategori</Label><select id="transaction-category" {...register("categoryId")} className="h-9 w-full rounded-md border border-stone-300 bg-white px-2 text-sm"><option value="">Tanpa kategori</option>{categoryOptions.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></div><div className="space-y-1"><Label htmlFor="transaction-notes">Catatan</Label><Input id="transaction-notes" {...register("notes")} /></div></div>
      <div className="flex flex-wrap gap-2"><Input aria-label="Nama kategori baru" placeholder="Kategori baru, misalnya Listrik" value={categoryName} onChange={(event) => setCategoryName(event.target.value)} className="sm:max-w-xs" /><Button type="button" size="sm" variant="outline" disabled={addingCategory || !categoryName.trim()} onClick={async () => {
        setAddingCategory(true); setError(null);
        try { const result = await createCategoryAction(householdId, categoryName); if (!result.success || !result.data) throw new Error(result.error); setCategoryOptions((current) => current.some((category) => category.id === result.data.id) ? current : [...current, result.data]); setValue("categoryId", result.data.id); setCategoryName(""); }
        catch (failure) { setError(failure instanceof Error ? failure.message : "Gagal menambah kategori"); } finally { setAddingCategory(false); }
      }}>Tambah kategori</Button></div>
      <details className="rounded-lg border border-stone-200 p-3"><summary className="cursor-pointer text-sm text-stone-600">{values.receiptAttachmentId ? "Bukti transaksi terlampir" : "Lampirkan bukti saja (opsional)"}</summary><div className="mt-3 space-y-3"><p className="text-xs leading-relaxed text-stone-500">Simpan foto atau PDF sebagai bukti, tanpa mengisi rincian otomatis.</p><AttachmentUpload householdId={householdId} label="Lampiran struk" value={values.receiptAttachmentId} onBusyChange={attachmentBusy} onChange={(id) => setValue("receiptAttachmentId", id)} /></div></details>
    </section>
    <section className="space-y-3"><h2 className="font-semibold text-stone-900">Rincian item dan tanggung jawab</h2>{itemFields.fields.map((item, index) => <TransactionItemFields key={item.id} index={index} register={register} watch={watch} setValue={setValue} members={members} canRemove={itemFields.fields.length > 1} onRemove={() => itemFields.remove(index)} />)}<Button type="button" variant="outline" onClick={() => itemFields.append(newItem())}>Tambah item</Button></section>
    <TransactionPaymentFields payments={paymentFields.fields} members={members} register={register} remove={paymentFields.remove} append={() => {
      setAutoPayment(false); const unused = members.find((member) => member.isActive !== false && !(form.getValues("payments")).some((payment) => payment.memberId === member.id)); if (unused) paymentFields.append({ memberId: unused.id, amount: 0 });
    }} />
    {paymentFields.fields.length === 1 && <label className="flex items-center gap-2 text-xs text-stone-600"><input type="checkbox" checked={autoPayment} onChange={(event) => setAutoPayment(event.target.checked)} />Isi pembayaran tunggal sesuai total item</label>}
    {values.receiptTotal !== undefined && <section aria-label="Pemeriksaan total struk" className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/50 p-4"><h2 className="font-semibold text-stone-900">Cocokkan hasil scan dengan struk</h2><div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm"><p>Total pada struk<br /><strong>{formatIDR(values.receiptTotal)}</strong></p><p>Total item<br /><strong>{formatIDR(totals.itemsTotal)}</strong></p><p>Selisih<br /><strong>{formatIDR(totals.itemsTotal - BigInt(values.receiptTotal))}</strong></p></div>{totals.itemsTotal !== BigInt(values.receiptTotal) && <div className="space-y-1"><Label htmlFor="receipt-difference">Penjelasan selisih</Label><Input id="receipt-difference" {...register("receiptDifferenceReason")} placeholder="Perbaiki item atau jelaskan koreksi nominal" /><p className="text-xs text-amber-900">Nominal tidak akan disesuaikan diam-diam. Jelaskan selisih agar tercatat di riwayat audit.</p></div>}</section>}
    <div className="flex flex-wrap justify-between gap-3 rounded-lg border border-stone-200 bg-stone-50 p-4 text-sm"><span>Total item: <strong className="font-mono">{formatIDR(totals.itemsTotal)}</strong></span><span>Total pembayaran: <strong className="font-mono">{formatIDR(totals.paymentsTotal)}</strong></span></div>
    {Object.keys(errors).length > 0 && <p role="alert" className="rounded border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{errors.receiptDifferenceReason?.message || errors.title?.message || errors.items?.message || errors.payments?.message || "Periksa kembali kolom wajib, nominal, dan pembagian setiap item."}</p>}
    {error && <p role="alert" className="rounded border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    {hasCurrentPreview && preview && <TransactionReview preview={preview.data} />}
    {!hasCurrentPreview && preview && <p className="text-xs text-amber-800">Formulir berubah. Periksa kembali saldo sebelum menyimpan.</p>}
    <div className="flex flex-wrap justify-end gap-3"><Button type="button" variant="outline" disabled={reviewing || isSubmitting || uploadCount > 0} onClick={() => void inspect()}>{reviewing ? "Memeriksa…" : "Periksa pembagian dan saldo"}</Button><Button type="submit" disabled={!hasCurrentPreview || reviewing || isSubmitting || uploadCount > 0}>{isSubmitting && !reviewing ? "Menyimpan…" : edit ? "Simpan perubahan" : "Simpan transaksi"}</Button></div>
  </fieldset></form>;
}
