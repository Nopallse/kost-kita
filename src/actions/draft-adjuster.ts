"use server";

import { GoogleGenAI } from "@google/genai";
import { requireHouseholdMember } from "@/lib/auth-guard";
import { prisma } from "@/lib/db";
import { z } from "zod";
import { transactionFieldsSchema } from "@/schemas/transaction";
import { buildTransactionDraft } from "@/lib/financial-engine/transaction-draft";
import { parseAiJson } from "@/schemas/receipt";

export interface DraftItem {
  id?: string;
  name: string;
  quantity: number;
  unitPrice: number;
  splitType: "SHARED" | "PERSONAL" | "CUSTOM";
  participantMemberIds: string[];
  assignedMemberId: string;
  customAllocations: { memberId: string; amount: number }[];
}

export interface DraftPayment {
  memberId: string;
  amount: number;
}

export interface TransactionDraftState {
  title: string;
  date: string;
  notes?: string | null;
  items: DraftItem[];
  payments: DraftPayment[];
}

export interface AdjustDraftPayload {
  householdId: string;
  userPrompt: string;
  currentDraft: TransactionDraftState;
  members: { id: string; name: string }[];
  currentMemberId: string;
}

export interface AdjustDraftResult {
  success: boolean;
  data?: {
    adjustedDraft: TransactionDraftState;
    explanation: string;
  };
  error?: string;
}

/**
 * Server action to intelligently adjust a transaction draft based on natural language instructions.
 */
export async function adjustTransactionDraftAction(
  payload: AdjustDraftPayload
): Promise<AdjustDraftResult> {
  try {
    const { householdId, userPrompt, currentDraft } = payload;

    if (!userPrompt || userPrompt.trim() === "") {
      return {
        success: false,
        error: "Instruksi prompt tidak boleh kosong.",
      };
    }

    // 1. Authorization guard
    const { membership } = await requireHouseholdMember(householdId);
    const currentMemberId = membership.id;
    const dbMembers = await prisma.householdMember.findMany({ where: { householdId }, include: { user: { select: { name: true } } } });
    const members = dbMembers.map((member) => ({ id: member.id, name: member.nickname || member.user.name || "Anggota", isActive: member.isActive }));

    // 2. Validate API key
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey.trim() === "" || apiKey === "your-gemini-api-key-here") {
      return {
        success: false,
        error:
          "Asisten belum tersedia. Kamu tetap bisa mengisi atau mengubah rincian secara manual.",
      };
    }

    const ai = new GoogleGenAI({ apiKey });

    const systemInstruction = `Anda adalah asisten AI keuangan bersama KostKita yang bertugas memodifikasi DRAFT TRANSAKSI berdasarkan perintah bahasa alami (Bahasa Indonesia).

DAFTAR ANGGOTA KOST:
Anggota dengan isActive=false sudah keluar. Instruksi "semua anggota" hanya mencakup anggota aktif. Referensi anggota keluar hanya boleh dipertahankan jika sudah ada pada draft historis; jangan menambah beban baru untuk mereka.
${JSON.stringify(members, null, 2)}
Catatan: ID pengguna saat ini yang sedang aktif adalah "${currentMemberId}". Jika pengguna berkata "saya", "punya saya", atau "milikku", rujuklah ke ID ini.

DRAFT TRANSAKSI SAAT INI:
${JSON.stringify(currentDraft, null, 2)}

PERINTAH MODIFIKASI DARI PENGGUNA:
"${userPrompt.trim()}"

ATURAN REKAYASA KEUANGAN:
1. Pahami nama anggota yang disebut pengguna dan cocokkan dengan 'id' yang sesuai dari DAFTAR ANGGOTA.
2. Tipe Pembagian (splitType):
   - "SHARED": Dibagi rata di antara anggota yang ada di 'participantMemberIds' (array of memberId). Jika pengguna bilang "bagi ke semua", masukkan seluruh ID anggota. Jika bilang "cuma buat Budi dan Naufal", masukkan hanya ID mereka.
   - "PERSONAL": Beban 100% milik satu orang. Set 'assignedMemberId' ke ID orang tersebut.
   - "CUSTOM": Pembagian nominal spesifik. Set 'customAllocations' berupa array [{ memberId, amount }]. Pastikan jumlah nominal sama persis dengan subtotal item (quantity * unitPrice).
3. Modifikasi Item:
   - Pengguna bisa meminta mengubah harga ("ganti harga telur jadi 30rb"), menambah item ("tambah kopi 15rb"), menghapus item ("hapus kantong plastik"), atau mengubah kuantitas.
   - Setiap item wajib memiliki: name (string), quantity (integer >= 1), unitPrice (integer >= 0).
   - Pastikan setiap item memiliki 'splitType', 'participantMemberIds', 'assignedMemberId', dan 'customAllocations' yang valid untuk semua anggota.
4. Sinkronisasi Pembayaran (Payments):
   - Hitung total belanja: totalAmount = sum(item.quantity * item.unitPrice).
   - Jika pengguna mengubah siapa yang membayar (contoh: "yang bayar Andi", "Budi bayar 50rb dan Dimas sisanya"), perbarui array 'payments'.
   - Jika pengguna tidak menyebut siapa yang bayar, sesuaikan total pembayaran pada 'payments' agar jumlahnya sama persis dengan total seluruh item baru (jika hanya ada 1 pembayar, set nominal pembayar tersebut = totalAmount).
5. Output:
   Kembalikan HANYA JSON murni (valid JSON) tanpa markdown fences tambahan.
   Skema JSON:
   {
     "adjustedDraft": {
       "title": "Judul Transaksi",
       "date": "YYYY-MM-DD",
       "notes": "Catatan tambahan atau null",
       "items": [
         {
           "id": "id item",
           "name": "nama item",
           "quantity": 1,
           "unitPrice": 15000,
           "splitType": "SHARED | PERSONAL | CUSTOM",
           "participantMemberIds": ["id1", "id2"],
           "assignedMemberId": "id1",
           "customAllocations": [{"memberId": "id1", "amount": 15000}]
         }
       ],
       "payments": [
         {
           "memberId": "id1",
           "amount": 15000
         }
       ]
     },
     "explanation": "Penjelasan ringkas dalam bahasa Indonesia tentang apa saja yang telah diubah (1-2 kalimat ramah)."
   }`;

    const SUPPORTED_MODELS = [
      "gemini-3.5-flash-lite",
      "gemini-3.8-flash",
      "gemini-3.5-flash",
      "gemini-flash-latest",
      "gemini-2.5-flash",
      "gemini-2.0-flash",
    ];

    let responseText: string | undefined;
    let lastError: any = null;

    for (const model of SUPPORTED_MODELS) {
      try {
        const response = await ai.models.generateContent({
          model,
          contents: [
            {
              text: systemInstruction,
            },
          ],
          config: {
            responseMimeType: "application/json",
            temperature: 0.2,
          },
        });

        if (response.text) {
          responseText = response.text;
          break;
        }
      } catch (err: any) {
        lastError = err;
        console.warn(`Model ${model} failed for adjustDraft, trying next candidate:`, err?.message || err);
      }
    }

    if (!responseText) {
      return {
        success: false,
        error:
          lastError?.message ||
          "Gemini tidak memberikan respons modifikasi draf. Silakan coba kembali.",
      };
    }

    const parsed = z.object({
      adjustedDraft: transactionFieldsSchema.pick({ title: true, date: true, notes: true, items: true, payments: true }),
      explanation: z.string().min(1).max(500),
    }).parse(parseAiJson(responseText));
    const canonical = buildTransactionDraft({ ...parsed.adjustedDraft, householdId });
    const validIds = new Set(members.map((member) => member.id));
    const referencedIds = [...canonical.payments.map((payment) => payment.memberId), ...canonical.items.flatMap((item) => item.allocations.map((allocation) => allocation.memberId))];
    if (referencedIds.some((id) => !validIds.has(id))) throw new Error("AI menyebut anggota di luar rumah tangga. Periksa draft secara manual.");
    const adjustedDraft: TransactionDraftState = {
      ...parsed.adjustedDraft,
      date: typeof parsed.adjustedDraft.date === "string" ? parsed.adjustedDraft.date : parsed.adjustedDraft.date.toISOString().slice(0, 10),
      items: parsed.adjustedDraft.items.map((item) => ({ ...item, assignedMemberId: item.assignedMemberId || currentMemberId })),
    };

    return {
      success: true,
      data: {
        adjustedDraft,
        explanation:
          parsed.explanation ||
          "Draf transaksi telah disesuaikan berdasarkan instruksi Anda.",
      },
    };
  } catch (err: any) {
    console.error("Adjust Draft Server Action Error:", err);
    return {
      success: false,
      error:
        err?.message ||
        "Gagal menyesuaikan draf dengan AI. Pastikan instruksi jelas dan coba lagi.",
    };
  }
}

