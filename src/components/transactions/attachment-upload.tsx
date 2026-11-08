"use client";

import { useId, useState } from "react";
import { uploadAttachmentAction } from "@/actions/attachments";

export function AttachmentUpload({ householdId, label, value, onChange, onBusyChange }: {
  householdId: string; label: string; value?: string | null;
  onChange: (id: string | null, url?: string) => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  return <div className="space-y-2 text-xs">
    <label htmlFor={id} className="block font-medium text-stone-700">{label}</label>
    <input id={id} type="file" accept="image/png,image/jpeg,image/webp,application/pdf" disabled={busy}
      className="block w-full min-w-0 rounded border border-stone-200 p-2 file:mr-3 file:rounded file:border-0 file:bg-stone-100 file:px-3 file:py-1.5"
      onChange={async (event) => {
        const file = event.target.files?.[0];
        if (!file) return;
        setError(null); setBusy(true); onBusyChange?.(true);
        try {
          const form = new FormData(); form.set("householdId", householdId); form.set("file", file);
          const result = await uploadAttachmentAction(form);
          if (!result.success || !result.data) throw new Error(result.error || "Unggah gagal");
          setName(result.data.fileName); onChange(result.data.id, result.data.url);
        } catch (failure) { setError(failure instanceof Error ? failure.message : "Unggah gagal"); }
        finally { setBusy(false); onBusyChange?.(false); }
      }} />
    <p className="text-stone-500">PNG, JPG, WEBP, atau PDF · maksimal 2 MB · hanya anggota rumah tangga yang dapat membuka.</p>
    {busy && <p role="status">Mengunggah lampiran…</p>}
    {value && <div className="flex gap-3"><a href={`/api/attachments/${value}`} target="_blank" rel="noreferrer" className="text-emerald-800 underline">{name || "Lihat lampiran"}</a><button type="button" onClick={() => { onChange(null); setName(""); }} className="text-stone-500 underline">Lepaskan dari formulir</button></div>}
    {error && <p role="alert" className="text-rose-800">{error}</p>}
  </div>;
}
