import { z } from "zod";
import { idrAmountSchema } from "./money";
import { validDateOnly } from "@/lib/reporting-period";

export const transactionItemSchema = z.object({
  name: z.string().min(1, "Nama barang wajib diisi").max(100),
  quantity: z.coerce.number().int().min(1, "Kuantitas minimal 1").max(2147483647).default(1),
  unitPrice: idrAmountSchema,
  splitType: z.enum(["SHARED", "PERSONAL", "CUSTOM"]).default("SHARED"),
  // If SHARED:
  participantMemberIds: z.array(z.string().trim().min(1)).optional().default([]),
  // If PERSONAL:
  assignedMemberId: z.string().optional(),
  // If CUSTOM:
  customAllocations: z
    .array(
      z.object({
        memberId: z.string().trim().min(1),
        amount: idrAmountSchema,
      })
    )
    .optional()
    .default([]),
});

export type TransactionItemInput = z.infer<typeof transactionItemSchema>;

export const transactionPaymentSchema = z.object({
  memberId: z.string().min(1, "Anggota pembayar wajib dipilih"),
  amount: idrAmountSchema,
});

export type TransactionPaymentInput = z.infer<typeof transactionPaymentSchema>;

export const transactionFieldsSchema = z.object({
  householdId: z.string().min(1),
  title: z.string().min(2, "Judul transaksi minimal 2 karakter").max(100),
  date: z.string().or(z.date()).refine(
    (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? validDateOnly(value) : !Number.isNaN(new Date(value).getTime()),
    "Tanggal transaksi tidak valid"
  ).default(() => new Date()),
  categoryId: z.string().optional().nullable(),
  notes: z.string().max(500).optional().nullable(),
  idempotencyKey: z.string().uuid().optional(),
  receiptAttachmentId: z.string().min(1).optional().nullable(),
  receiptTotal: idrAmountSchema.optional(),
  receiptDifferenceReason: z.string().trim().max(255).optional(),
  items: z.array(transactionItemSchema).min(1, "Minimal harus ada 1 item belanja"),
  payments: z
    .array(transactionPaymentSchema)
    .min(1, "Minimal harus ada 1 pencatat pembayaran"),
});

export const createTransactionSchema = transactionFieldsSchema.superRefine((value, ctx) => {
  const payerIds = value.payments.map((payment) => payment.memberId);
  if (new Set(payerIds).size !== payerIds.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["payments"], message: "Anggota pembayar tidak boleh duplikat" });
  }

  if (value.items.every((item) => Number.isSafeInteger(item.unitPrice) && Number.isSafeInteger(item.quantity))) {
    const total = value.items.reduce((sum, item) => sum + BigInt(item.quantity) * BigInt(item.unitPrice), 0n);
    if (total > BigInt(Number.MAX_SAFE_INTEGER)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["items"], message: "Total transaksi melebihi batas integer aman" });
    }
    if (value.receiptTotal !== undefined && total !== BigInt(value.receiptTotal) && !value.receiptDifferenceReason) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["receiptDifferenceReason"], message: "Total item berbeda dari struk. Perbaiki item atau jelaskan selisihnya sebelum menyimpan." });
    }
  }
});

export type CreateTransactionInput = z.infer<typeof createTransactionSchema>;

export const updateTransactionSchema = z.object({
  transactionId: z.string().min(1),
  expectedVersion: z.number().int().min(1),
  transaction: createTransactionSchema,
});
export type UpdateTransactionInput = z.infer<typeof updateTransactionSchema>;

