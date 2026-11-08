"use server";

import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { requireHouseholdMember } from "@/lib/auth-guard";
import { parseReceiptResponse, receiptJsonSchema } from "@/schemas/receipt";

export interface ScannedReceiptItem { name: string; quantity: number; unitPrice: number; subtotal: number }
export interface ScannedReceiptData { merchantName?: string; suggestedTitle: string; date?: string; items: ScannedReceiptItem[]; totalAmount: number; notes?: string; itemsTotal?: number; difference?: number }
export type ScanReceiptActionResult = { success: boolean; data?: ScannedReceiptData; error?: string };

export async function scanReceiptAction(payload: { householdId: string; base64Image: string; mimeType: string }): Promise<ScanReceiptActionResult> {
  try {
    const input = z.object({ householdId: z.string().min(1), base64Image: z.string().min(1), mimeType: z.enum(["image/jpeg", "image/png", "image/webp", "image/heic"]) }).parse(payload);
    await requireHouseholdMember(input.householdId);
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === "your-gemini-api-key-here") return { success: false, error: "Fitur scan struk belum diaktifkan. Anda tetap dapat memasukkan item secara manual." };
    const ai = new GoogleGenAI({ apiKey });
    let lastError: unknown;
    for (const model of ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-3.5-flash", "gemini-flash-latest", "gemini-2.5-flash", "gemini-2.0-flash"]) {
      try {
        const response = await ai.models.generateContent({ model, contents: [
          { inlineData: { data: input.base64Image.replace(/^data:[^,]+,/, ""), mimeType: input.mimeType } },
          { text: "Baca struk belanja IDR secara teliti. Keluarkan nama toko, judul ringkas, tanggal YYYY-MM-DD bila tersedia, item, kuantitas integer, harga satuan integer, subtotal, dan total tercetak pada struk. Subtotal harus quantity*unitPrice. Gunakan harga bersih setelah diskon; masukkan pajak dan biaya layanan sebagai item tersendiri. Pertahankan total tercetak walaupun berbeda dari jumlah item; jangan mengarang item untuk menutup selisih. Semua nominal Rupiah integer. Kembalikan JSON sesuai schema." },
        ], config: { responseMimeType: "application/json", responseJsonSchema: receiptJsonSchema, temperature: 0.1 } });
        if (response.text) return { success: true, data: parseReceiptResponse(response.text) };
      } catch (error) { lastError = error; }
    }
    throw lastError ?? new Error("Struk belum dapat dibaca. Gunakan foto lebih jelas atau masukkan item manual.");
  } catch (error) {
    return { success: false, error: error instanceof z.ZodError ? "Data hasil scan belum konsisten. Periksa kuantitas, harga, dan subtotal pada struk atau masukkan item manual." : error instanceof Error ? error.message : "Gagal memproses struk" };
  }
}
