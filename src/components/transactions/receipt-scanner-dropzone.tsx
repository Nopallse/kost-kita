"use client";

import { useEffect, useId, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { scanReceiptAction, type ScannedReceiptData } from "@/actions/receipt-scanner";
import { uploadAttachmentAction } from "@/actions/attachments";
import { Button } from "@/components/ui/button";
import { AlertCircle, ArrowRight, Camera, CheckCircle2, ImagePlus, Loader2, RefreshCw, X } from "lucide-react";
import { cn, formatIDR } from "@/lib/utils";

interface ReceiptScannerDropzoneProps {
  householdId: string;
  disabled: boolean;
  hasDraft: boolean;
  onReceiptScanned: (data: ScannedReceiptData) => void;
  onAttachmentUploaded: (id: string) => void;
  onAttachmentRemoved: (id: string) => void;
  onBusyChange: (busy: boolean) => void;
  onViewDetails: () => void;
}

export function ReceiptScannerDropzone({ householdId, disabled, hasDraft,
  onReceiptScanned, onAttachmentUploaded, onAttachmentRemoved, onBusyChange, onViewDetails,
}: ReceiptScannerDropzoneProps) {
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const uploaded = useRef<{ file: File; id: string } | null>(null);
  const processing = useRef(false);
  const unavailable = disabled || busy;

  useEffect(() => {
    if (!file) { setPreview(null); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function selectFile(next: File) {
    if (unavailable || processing.current) return;
    setError(null);
    if (!["image/jpeg", "image/png", "image/webp"].includes(next.type)) {
      setError("Pilih foto berformat JPG, PNG, atau WEBP. PDF dapat dilampirkan lewat bagian bukti transaksi.");
      return;
    }
    if (next.size > 2 * 1024 * 1024) {
      setError("Foto melebihi 2 MB. Coba potong area di luar struk atau pilih gambar yang lebih kecil.");
      return;
    }
    if (uploaded.current) onAttachmentRemoved(uploaded.current.id);
    uploaded.current = null;
    setFile(next); setResult(null);
  }

  function clearFile() {
    if (unavailable) return;
    if (uploaded.current) onAttachmentRemoved(uploaded.current.id);
    uploaded.current = null;
    setFile(null); setError(null); setResult(null);
  }

  async function scan() {
    if (!file || unavailable || processing.current) return;
    processing.current = true;
    setBusy(true); onBusyChange(true); setError(null); setResult(null);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Foto belum dapat dibuka. Pilih ulang fotonya."));
        reader.onerror = () => reject(new Error("Foto belum dapat dibuka. Pilih ulang fotonya."));
        reader.readAsDataURL(file);
      });
      if (uploaded.current?.file !== file) {
        const data = new FormData();
        data.set("householdId", householdId); data.set("file", file);
        const attachment = await uploadAttachmentAction(data);
        if (!attachment.success || !attachment.data) throw new Error(attachment.error || "Foto belum berhasil diunggah. Coba lagi.");
        uploaded.current = { file, id: attachment.data.id };
      }
      onAttachmentUploaded(uploaded.current.id);
      const response = await scanReceiptAction({ householdId, base64Image: base64, mimeType: file.type });
      if (!response.success || !response.data) throw new Error(response.error || "Struk belum terbaca. Coba foto yang lebih jelas atau isi manual.");
      onReceiptScanned(response.data);
      setResult(`${response.data.items.length} item dengan total ${formatIDR(response.data.totalAmount)} sudah masuk ke rincian.`);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Struk belum terbaca. Coba lagi atau isi rincian manual.");
    } finally {
      processing.current = false;
      setBusy(false); onBusyChange(false);
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault(); setIsDragging(false);
    const next = event.dataTransfer.files[0];
    if (next) selectFile(next);
  }

  function onPaste(event: ClipboardEvent<HTMLDivElement>) {
    const next = Array.from(event.clipboardData.items).find((item) => item.type.startsWith("image/"))?.getAsFile();
    if (next) { event.preventDefault(); selectFile(next); }
  }

  return (
    <div className="space-y-4" aria-busy={busy}>
      <input ref={fileInput} type="file" aria-label="Pilih foto struk" accept="image/jpeg,image/png,image/webp" className="hidden" disabled={unavailable}
        onChange={(event) => { const next = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (next) selectFile(next); }} />
      <input ref={cameraInput} type="file" aria-label="Ambil foto struk" accept="image/jpeg,image/png,image/webp" capture="environment" className="hidden" disabled={unavailable}
        onChange={(event) => { const next = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (next) selectFile(next); }} />
      <div tabIndex={0} role="group" aria-label="Foto struk belanja" aria-describedby={`${id}-hint`} onPaste={onPaste}
        onDragOver={(event) => { event.preventDefault(); if (!unavailable) setIsDragging(true); }}
        onDragLeave={(event) => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setIsDragging(false); }} onDrop={onDrop}
        className={cn("rounded-xl border border-dashed p-4 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2 sm:p-6", isDragging ? "border-emerald-600 bg-emerald-50" : "border-stone-300 bg-stone-50/60")}>
        {file && preview ? (
          <div className="flex gap-4">
            <a href={preview} target="_blank" rel="noreferrer" className="shrink-0 rounded-lg border border-stone-200 bg-white p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700" aria-label="Lihat foto struk ukuran penuh">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={preview} alt="Pratinjau foto struk" className="h-32 w-24 rounded object-contain sm:h-40 sm:w-28" />
            </a>
            <div className="flex min-w-0 flex-1 flex-col items-start justify-center gap-2">
              <p className="max-w-full truncate text-sm font-medium text-stone-900" title={file.name}>{file.name}</p>
              <p className="text-xs text-stone-500">{Math.ceil(file.size / 1024)} KB · Ketuk foto untuk memperbesar</p>
              <div className="-ml-2 flex flex-wrap gap-1">
                <Button type="button" variant="ghost" disabled={unavailable} onClick={() => fileInput.current?.click()} className="min-h-11 gap-1.5 px-2 text-xs text-stone-600"><RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Ganti foto</Button>
                <Button type="button" variant="ghost" disabled={unavailable} onClick={clearFile} className="min-h-11 gap-1.5 px-2 text-xs text-stone-600"><X className="h-3.5 w-3.5" aria-hidden="true" /> Hapus foto</Button>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center text-center">
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-stone-200 bg-white text-emerald-800"><ImagePlus className="h-5 w-5" aria-hidden="true" /></div>
            <p className="text-sm font-medium text-stone-900">Punya struk? Mulai dari fotonya.</p>
            <p className="mt-1 text-sm leading-relaxed text-stone-500">Pastikan daftar barang dan total terlihat jelas.</p>
            <div className="mt-4 grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
              <Button type="button" variant="outline" disabled={unavailable} onClick={() => cameraInput.current?.click()} className="min-h-11 gap-2 bg-white px-3 sm:px-4"><Camera className="h-4 w-4" aria-hidden="true" /> Ambil foto</Button>
              <Button type="button" disabled={unavailable} onClick={() => fileInput.current?.click()} className="min-h-11 gap-2 bg-emerald-800 px-3 hover:bg-emerald-900 sm:px-4"><ImagePlus className="h-4 w-4" aria-hidden="true" /> Pilih foto</Button>
            </div>
            <p className="mt-3 hidden text-xs text-stone-400 sm:block">Bisa juga seret gambar atau tempel screenshot di sini.</p>
          </div>
        )}
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p id={`${id}-hint`} className="text-xs leading-relaxed text-stone-500">JPG, PNG, atau WEBP · Maks. 2 MB<br />Foto juga disimpan sebagai bukti transaksi.</p>
        {file && <Button type="button" disabled={unavailable} onClick={() => void scan()} className="min-h-11 gap-2 bg-emerald-800 hover:bg-emerald-900">
          {busy ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" /> : <ArrowRight className="h-4 w-4" aria-hidden="true" />}
          {busy ? "Membaca struk…" : result ? "Baca ulang struk" : hasDraft ? "Ganti rincian dari struk" : "Baca struk"}
        </Button>}
      </div>
      {file && hasDraft && !result && <p className="text-xs leading-relaxed text-stone-600">Hasil pembacaan akan mengganti rincian yang sudah diisi. Pembagian awal dibuat rata ke anggota aktif.</p>}
      {busy && <p role="status" className="text-sm text-stone-600">Sedang membaca barang dan harga. Tunggu sebentar, ya.</p>}
      {error && <div role="alert" className="flex gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm leading-relaxed text-amber-900"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><div><p>{error}</p>{uploaded.current && <p className="mt-1 text-xs">Foto sudah terlampir. Kamu bisa melanjutkan dengan isi manual.</p>}</div></div>}
      {result && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"><div className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><p>{result}</p></div><Button type="button" variant="link" onClick={onViewDetails} className="mt-1 min-h-11 gap-1 px-0 text-emerald-800">Periksa rincian <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" /></Button></div>}
    </div>
  );
}
