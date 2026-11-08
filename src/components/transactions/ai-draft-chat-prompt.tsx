"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { adjustTransactionDraftAction, type TransactionDraftState } from "@/actions/draft-adjuster";
import { Button } from "@/components/ui/button";
import { AlertCircle, ArrowRight, CheckCircle2, Loader2 } from "lucide-react";

interface AiDraftChatPromptProps {
  householdId: string;
  currentMemberId: string;
  members: { id: string; name: string }[];
  currentDraft: TransactionDraftState;
  disabled: boolean;
  onDraftAdjusted: (newDraft: TransactionDraftState) => void;
  onBusyChange: (busy: boolean) => void;
  onViewDetails: () => void;
}

export function AiDraftChatPrompt({ householdId, currentMemberId, members, currentDraft, disabled,
  onDraftAdjusted, onBusyChange, onViewDetails,
}: AiDraftChatPromptProps) {
  const id = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const processing = useRef(false);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [explanation, setExplanation] = useState<string | null>(null);
  const hasDraft = currentDraft.items.some((item) => item.name.trim());
  const unavailable = disabled || busy;
  const suggestions = hasDraft ? [
    { label: "Bagi rata", text: "Bagi rata semua item ke seluruh anggota aktif." },
    { label: "Item pribadi", text: "Jadikan item terakhir pengeluaran pribadi saya." },
    { label: "Saya yang bayar", text: "Saya yang membayar seluruh belanja ini. Pertahankan pembagian tanggung jawabnya." },
  ] : [
    { label: "Belanja bersama", text: "Belanja beras 60 ribu dan telur 30 ribu. Saya yang bayar, dibagi rata ke semua anggota." },
    { label: "Belanja pribadi", text: "Beli sampo 25 ribu untuk saya sendiri. Saya yang bayar." },
    { label: "Pembagian campuran", text: "Beli beras 60 ribu untuk semua anggota dan kopi 15 ribu untuk saya sendiri. Saya yang bayar semuanya." },
  ];

  async function submit() {
    if (!prompt.trim() || unavailable || processing.current) return;
    processing.current = true;
    setError(null); setExplanation(null); setBusy(true); onBusyChange(true);
    try {
      const response = await adjustTransactionDraftAction({ householdId, currentMemberId, members, currentDraft, userPrompt: prompt.trim() });
      if (!response.success || !response.data) throw new Error(response.error || "Rincian belum dapat disusun. Coba tulis lebih jelas atau isi manual.");
      onDraftAdjusted(response.data.adjustedDraft);
      setExplanation(response.data.explanation);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Rincian belum dapat disusun. Teks kamu tetap ada, silakan coba lagi.");
    } finally {
      processing.current = false;
      setBusy(false); onBusyChange(false);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submit();
    }
  }

  return (
    <div className="space-y-4" aria-busy={busy}>
      <div className="space-y-2">
        <label htmlFor={id} className="block text-sm font-medium text-stone-900">{hasDraft ? "Apa yang ingin kamu ubah?" : "Ceritakan belanjamu"}</label>
        <p id={`${id}-hint`} className="text-sm leading-relaxed text-stone-500">Sebutkan barang, harga, siapa yang membayar, dan untuk siapa belanjanya.</p>
        <textarea ref={input} id={id} rows={4} value={prompt} maxLength={2000} disabled={unavailable} aria-describedby={`${id}-hint`} onKeyDown={onKeyDown}
          onChange={(event) => { setPrompt(event.target.value); setError(null); setExplanation(null); }}
          placeholder={hasDraft ? "Contoh: Beras dibagi rata, kopi untuk saya sendiri. Semua dibayar oleh saya." : "Tadi belanja beras 60 ribu dan telur 30 ribu. Saya yang bayar, dibagi rata ke semua anggota."}
          className="block min-h-32 w-full resize-y rounded-xl border border-stone-300 bg-stone-50/50 px-4 py-3 text-base leading-relaxed text-stone-900 placeholder:text-stone-400 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/15 disabled:opacity-60 sm:text-sm" />
      </div>
      <div className="space-y-2">
        <p className="text-xs text-stone-500">{hasDraft ? "Butuh ide instruksi?" : "Coba mulai dari contoh:"}</p>
        <div className="flex flex-wrap gap-2">
          {suggestions.map((suggestion) => <button key={suggestion.label} type="button" disabled={unavailable}
            onClick={() => { setPrompt(suggestion.text); setError(null); setExplanation(null); input.current?.focus(); }}
            className="min-h-11 rounded-full border border-stone-200 bg-white px-3 py-2 text-xs text-stone-600 transition-colors hover:border-emerald-700/40 hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 disabled:opacity-50">{suggestion.label}</button>)}
        </div>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="hidden text-xs text-stone-400 sm:block">Enter untuk baris baru · Ctrl / ⌘ + Enter untuk lanjut</p>
        <Button type="button" disabled={unavailable || !prompt.trim()} onClick={() => void submit()} className="min-h-11 gap-2 bg-emerald-800 hover:bg-emerald-900 sm:ml-auto">
          {busy ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" /> : <ArrowRight className="h-4 w-4" aria-hidden="true" />}
          {busy ? "Menyusun rincian…" : hasDraft ? "Perbarui rincian" : "Buat rincian"}
        </Button>
      </div>
      {busy && <p role="status" className="text-sm text-stone-600">Sedang menyusun barang, pembagian, dan pembayaran dari ceritamu.</p>}
      {error && <div role="alert" className="flex gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm leading-relaxed text-amber-900"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><p>{error}</p></div>}
      {explanation && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"><div className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><div><p className="font-medium">Rincian siap diperiksa</p><p className="mt-1 leading-relaxed">{explanation}</p></div></div><Button type="button" variant="link" onClick={onViewDetails} className="mt-1 min-h-11 gap-1 px-0 text-emerald-800">Periksa rincian <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" /></Button></div>}
    </div>
  );
}
