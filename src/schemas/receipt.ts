import { z } from "zod";
import { validDateOnly } from "@/lib/reporting-period";

const money = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
export const receiptItemSchema = z.object({
  name: z.string().trim().min(1).max(100), quantity: z.number().int().min(1).max(2147483647), unitPrice: money, subtotal: money,
}).superRefine((item, ctx) => {
  if (Number.isSafeInteger(item.quantity) && Number.isSafeInteger(item.unitPrice) && Number.isSafeInteger(item.subtotal) && BigInt(item.quantity) * BigInt(item.unitPrice) !== BigInt(item.subtotal)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Subtotal ${item.name} tidak sesuai kuantitas × harga. Periksa struk secara manual.` });
  }
});
export const scannedReceiptSchema = z.object({
  merchantName: z.string().max(150).nullish(), suggestedTitle: z.string().trim().min(1).max(100),
  date: z.string().refine(validDateOnly, "Tanggal struk tidak valid").nullish(), items: z.array(receiptItemSchema).min(1).max(200), totalAmount: money,
  notes: z.string().max(500).nullish(),
}).superRefine((value, ctx) => {
  if (value.items.every((item) => Number.isSafeInteger(item.subtotal))) {
    if (value.items.reduce((sum, item) => sum + BigInt(item.subtotal), 0n) > BigInt(Number.MAX_SAFE_INTEGER)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Total item melebihi batas aman" });
  }
});

export const receiptJsonSchema = {
  type: "object", required: ["suggestedTitle", "items", "totalAmount"],
  properties: {
    merchantName: { type: ["string", "null"] }, suggestedTitle: { type: "string" }, date: { type: ["string", "null"] }, notes: { type: ["string", "null"] },
    totalAmount: { type: "integer", minimum: 0 },
    items: { type: "array", minItems: 1, items: { type: "object", required: ["name", "quantity", "unitPrice", "subtotal"], properties: {
      name: { type: "string" }, quantity: { type: "integer", minimum: 1 }, unitPrice: { type: "integer", minimum: 0 }, subtotal: { type: "integer", minimum: 0 },
    } } },
  },
};

export function parseAiJson(text: string): unknown {
  return JSON.parse(text.trim().replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, ""));
}

export function parseReceiptResponse(text: string) {
  const value = scannedReceiptSchema.parse(parseAiJson(text));
  const itemsTotal = value.items.reduce((sum, item) => sum + BigInt(item.subtotal), 0n);
  return { ...value, merchantName: value.merchantName ?? undefined, date: value.date ?? undefined, notes: value.notes ?? undefined,
    itemsTotal: Number(itemsTotal), difference: Number(itemsTotal - BigInt(value.totalAmount)) };
}
