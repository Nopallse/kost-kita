"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { createSettlementAction } from "@/actions/settlements";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { formatIDR } from "@/lib/utils";
import { HandCoins, Loader2, Send, X, AlertCircle } from "lucide-react";
import { AttachmentUpload } from "@/components/transactions/attachment-upload";

interface MemberOption {
  id: string;
  name: string;
  isActive?: boolean;
}

interface SettlementDialogProps {
  householdId: string;
  currentMemberId: string;
  members: MemberOption[];
  prefilledPayeeId?: string;
  prefilledAmount?: number;
  triggerButtonText?: string;
  canRecordForOthers?: boolean;
  prefilledPayerId?: string;
}

export function SettlementDialog({
  householdId,
  currentMemberId,
  members,
  prefilledPayeeId,
  prefilledAmount,
  triggerButtonText = "Catat Pelunasan",
  canRecordForOthers = false,
  prefilledPayerId,
}: SettlementDialogProps) {
  const router = useRouter();
  const [isOpen, setIsOpen] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  // Available payees: all members except self
  const [payerId, setPayerId] = React.useState(prefilledPayerId || currentMemberId);
  const eligiblePayees = members.filter((m) => m.id !== payerId);

  const [payeeId, setPayeeId] = React.useState(
    prefilledPayeeId || eligiblePayees[0]?.id || ""
  );
  const [amount, setAmount] = React.useState(prefilledAmount || 0);
  const [notes, setNotes] = React.useState("");
  const [proofAttachmentId, setProofAttachmentId] = React.useState<string | null>(null);
  const [uploadingProof, setUploadingProof] = React.useState(false);
  const request = React.useRef<{ fingerprint: string; key: string } | null>(null);
  const trigger = React.useRef<HTMLButtonElement>(null);
  const modal = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!isOpen) return;
    const first = modal.current?.querySelector<HTMLElement>("button, select, input");
    first?.focus();
    const previousOverflow = document.body.style.overflow;
    const triggerButton = trigger.current;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previousOverflow; triggerButton?.focus(); };
  }, [isOpen]);

  React.useEffect(() => {
    if (prefilledPayeeId) setPayeeId(prefilledPayeeId);
    if (prefilledAmount) setAmount(prefilledAmount);
    if (prefilledPayerId) setPayerId(prefilledPayerId);
  }, [prefilledPayeeId, prefilledAmount, prefilledPayerId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (uploadingProof) { setErrorMessage("Tunggu sampai bukti transfer selesai diunggah."); return; }

    if (!payeeId) {
      setErrorMessage("Pilih anggota penerima transfer dana.");
      return;
    }

    if (amount <= 0) {
      setErrorMessage("Nominal transfer pelunasan harus lebih besar dari Rp0.");
      return;
    }

    setIsSubmitting(true);

    try {
      const fingerprint = JSON.stringify({ payerId, payeeId, amount, notes, proofAttachmentId });
      if (request.current?.fingerprint !== fingerprint) request.current = { fingerprint, key: crypto.randomUUID() };
      const res = await createSettlementAction({
        householdId,
        payerMemberId: payerId,
        payeeMemberId: payeeId,
        amount,
        notes: notes.trim() || undefined,
        proofAttachmentId,
        idempotencyKey: request.current.key,
      });

      if (!res.success) {
        setErrorMessage(res.error || "Gagal mencatat pelunasan");
      } else {
        setIsOpen(false);
        request.current = null;
        setProofAttachmentId(null);
        router.refresh();
      }
    } catch {
      setErrorMessage("Terjadi kesalahan teknis saat menyimpan pelunasan.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <Button
        ref={trigger}
        size="sm"
        onClick={() => setIsOpen(true)}
        className="text-xs bg-emerald-800 hover:bg-emerald-900 text-white gap-1.5"
      >
        <HandCoins className="h-3.5 w-3.5" />
        {triggerButtonText}
      </Button>

      {isOpen && (
        <div ref={modal} role="dialog" aria-modal="true" aria-label="Catat transfer pelunasan" className="fixed inset-0 z-50 bg-stone-900/40 flex items-end sm:items-center justify-center p-0 sm:p-4" onKeyDown={(event) => {
          if (event.key === "Escape" && !isSubmitting && !uploadingProof) { event.preventDefault(); setIsOpen(false); }
          if (event.key === "Tab") {
            const controls = modal.current?.querySelectorAll<HTMLElement>('button:not([disabled]), select:not([disabled]), input:not([disabled]), a[href]');
            const first = controls?.[0]; const last = controls?.[controls.length - 1];
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
            if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
          }
        }}>
          <Card className="sm:max-w-md max-h-[92dvh] overflow-y-auto w-full rounded-b-none sm:rounded-xl bg-white border-stone-200 shadow-xl">
            <div aria-hidden="true" className="mx-auto mt-3 h-1 w-10 rounded-full bg-stone-300 sm:hidden" />
            <form onSubmit={handleSubmit}>
              <CardHeader className="flex flex-row items-start justify-between pb-3">
                <div>
                  <CardTitle className="text-base font-semibold text-stone-900 flex items-center gap-2">
                    <HandCoins className="h-4 w-4 text-emerald-800" />
                    Catat Transfer Pelunasan
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Klaim transfer reimbursement yang telah Anda kirimkan.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label="Tutup dialog"
                  disabled={isSubmitting || uploadingProof}
                  onClick={() => setIsOpen(false)}
                  className="h-8 w-8 p-0 text-stone-400 hover:text-stone-700"
                >
                  <X className="h-4 w-4" />
                </Button>
              </CardHeader>

              <CardContent className="space-y-4">
                {canRecordForOthers && <div className="space-y-1.5"><Label htmlFor="settlement-payer">Pengirim dana</Label><select id="settlement-payer" value={payerId} disabled={isSubmitting} className="w-full rounded border border-stone-300 p-2 text-xs" onChange={(event) => { setPayerId(event.target.value); if (payeeId === event.target.value) setPayeeId(members.find((m) => m.id !== event.target.value)?.id || ""); }}>{members.map((member) => <option key={member.id} value={member.id}>{member.name}{member.isActive === false ? " (anggota keluar)" : ""}</option>)}</select><p className="text-xs text-stone-500">Admin dapat mencatat transfer anggota keluar. Keputusan tetap harus dikonfirmasi.</p></div>}
                {errorMessage && (
                  <div className="p-3 text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-md flex items-start gap-2">
                    <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{errorMessage}</span>
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="settlement-payee">Kirim Dana Kepada</Label>
                  <select
                    id="settlement-payee"
                    value={payeeId}
                    onChange={(e) => setPayeeId(e.target.value)}
                    required
                    disabled={isSubmitting}
                    className="w-full text-xs bg-white border border-stone-300 rounded px-2.5 py-2 text-stone-900"
                  >
                    {eligiblePayees.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}{m.isActive === false ? " (anggota keluar)" : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="settlement-amount">Nominal Transfer (Rp)</Label>
                    <span className="text-[11px] font-mono text-emerald-800 font-semibold">
                      {formatIDR(amount || 0)}
                    </span>
                  </div>
                  <Input
                    id="settlement-amount"
                    type="number"
                    min="1"
                    step="1"
                    placeholder="0"
                    value={amount || ""}
                    onChange={(e) =>
                      setAmount(Math.max(0, parseInt(e.target.value) || 0))
                    }
                    required
                    disabled={isSubmitting}
                    className="font-mono text-sm tabular-nums"
                  />
                </div>

                <AttachmentUpload householdId={householdId} label="Bukti transfer" value={proofAttachmentId} onChange={setProofAttachmentId} onBusyChange={setUploadingProof} />

                <div className="space-y-1.5">
                  <Label>Catatan / Metode Transfer</Label>
                  <Input
                    placeholder="Contoh: Transfer QRIS / BCA"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    disabled={isSubmitting}
                  />
                </div>

                <div className="p-3 bg-amber-50/70 border border-amber-200/80 rounded-md text-[11px] text-amber-800 space-y-1">
                  <div className="font-semibold flex items-center gap-1">
                    Aturan Buku Kas:
                  </div>
                  <p>
                    Status pelunasan ini akan dimulai sebagai <strong>PENDING</strong>.
                    Saldo buku kas baru akan berubah setelah penerima dana mengonfirmasi bahwa uang telah masuk ke rekening mereka.
                  </p>
                </div>
              </CardContent>

              <CardFooter className="flex items-center justify-end space-x-2 border-t border-stone-100 pt-4">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setIsOpen(false)}
                  disabled={isSubmitting || uploadingProof}
                >
                  Batal
                </Button>

                <Button
                  type="submit"
                  size="sm"
                  disabled={isSubmitting || uploadingProof || amount <= 0}
                  className="bg-emerald-800 hover:bg-emerald-900 text-white gap-1.5"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Mencatat...
                    </>
                  ) : (
                    <>
                      <Send className="h-3.5 w-3.5" />
                      Ajukan Pelunasan
                    </>
                  )}
                </Button>
              </CardFooter>
            </form>
          </Card>
        </div>
      )}
    </>
  );
}

