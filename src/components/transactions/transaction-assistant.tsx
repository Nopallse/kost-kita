"use client";

import { useId, useState } from "react";
import { ArrowRight, Camera, MessageSquareText, PenLine, Sparkles } from "lucide-react";
import type { ScannedReceiptData } from "@/actions/receipt-scanner";
import type { TransactionDraftState } from "@/actions/draft-adjuster";
import { Button } from "@/components/ui/button";
import { ReceiptScannerDropzone } from "./receipt-scanner-dropzone";
import { AiDraftChatPrompt } from "./ai-draft-chat-prompt";

interface TransactionAssistantProps {
  householdId: string;
  currentMemberId: string;
  members: { id: string; name: string }[];
  currentDraft: TransactionDraftState;
  disabled: boolean;
  onReceiptScanned: (data: ScannedReceiptData) => void;
  onDraftAdjusted: (data: TransactionDraftState) => void;
  onAttachmentUploaded: (id: string) => void;
  onAttachmentRemoved: (id: string) => void;
  onBusyChange: (busy: boolean) => void;
  onViewDetails: () => void;
}

const modes = [
  { value: "photo", label: "Foto struk", icon: Camera },
  { value: "text", label: "Tulis cerita", icon: MessageSquareText },
  { value: "manual", label: "Isi manual", icon: PenLine },
] as const;

export function TransactionAssistant(props: TransactionAssistantProps) {
  const id = useId();
  const [mode, setMode] = useState<(typeof modes)[number]["value"]>("photo");
  const hasDraft = props.currentDraft.items.some((item) => item.name.trim());

  return (
    <section aria-label="Cara mencatat pengeluaran" className="overflow-hidden rounded-2xl border border-stone-200 bg-white">
      <div className="space-y-5 p-4 sm:p-6">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-800"><Sparkles className="h-4 w-4" aria-hidden="true" /></div>
          <div className="space-y-1"><h2 className="text-base font-semibold tracking-tight text-stone-900">Mulai dengan cara yang paling mudah</h2><p className="text-sm leading-relaxed text-stone-500">Dari struk atau cerita, kami bantu susun rinciannya.</p></div>
        </div>
        <fieldset disabled={props.disabled}>
          <legend className="sr-only">Cara mengisi transaksi</legend>
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-stone-100 p-1">
            {modes.map(({ value, label, icon: Icon }) => <label key={value} className="relative min-w-0 cursor-pointer">
              <input type="radio" name={`${id}-entry-mode`} value={value} checked={mode === value} onChange={() => setMode(value)} aria-controls={`${id}-${value}`} className="peer sr-only" />
              <span className="flex min-h-12 items-center justify-center gap-1.5 rounded-lg px-1 py-2.5 text-xs font-medium text-stone-500 transition-colors peer-checked:bg-white peer-checked:text-emerald-900 peer-checked:shadow-sm peer-focus-visible:ring-2 peer-focus-visible:ring-emerald-700 peer-disabled:cursor-wait sm:gap-2 sm:text-sm"><Icon className="h-4 w-4 shrink-0" aria-hidden="true" />{label}</span>
            </label>)}
          </div>
        </fieldset>
        <div id={`${id}-photo`} hidden={mode !== "photo"}>
          <ReceiptScannerDropzone householdId={props.householdId} disabled={props.disabled} hasDraft={hasDraft} onReceiptScanned={props.onReceiptScanned} onAttachmentUploaded={props.onAttachmentUploaded} onAttachmentRemoved={props.onAttachmentRemoved} onBusyChange={props.onBusyChange} onViewDetails={props.onViewDetails} />
        </div>
        <div id={`${id}-text`} hidden={mode !== "text"}>
          <AiDraftChatPrompt householdId={props.householdId} currentMemberId={props.currentMemberId} members={props.members} currentDraft={props.currentDraft} disabled={props.disabled} onDraftAdjusted={props.onDraftAdjusted} onBusyChange={props.onBusyChange} onViewDetails={props.onViewDetails} />
        </div>
        <div id={`${id}-manual`} hidden={mode !== "manual"}>
          <div className="rounded-xl border border-stone-200 bg-stone-50/60 p-4 sm:p-5"><h3 className="text-sm font-medium text-stone-900">Isi sendiri, sesuai kebutuhanmu.</h3><p className="mt-2 text-sm leading-relaxed text-stone-500">Mulai dari judul, tambahkan barang, lalu pilih siapa yang menanggung dan siapa yang membayar.</p><Button type="button" variant="outline" disabled={props.disabled} onClick={props.onViewDetails} className="mt-4 min-h-11 gap-2 bg-white">Mulai isi rincian <ArrowRight className="h-4 w-4" aria-hidden="true" /></Button></div>
        </div>
      </div>
      <p className="border-t border-stone-100 bg-stone-50/60 px-4 py-3 text-xs leading-relaxed text-stone-500 sm:px-6">Periksa rincian dan pembagian sebelum menyimpan transaksi.</p>
    </section>
  );
}
