"use server";

import { saveAttachment } from "@/lib/attachments";

export async function uploadAttachmentAction(formData: FormData): Promise<{ success: boolean; data?: { id: string; fileName: string; url: string }; error?: string }> {
  try {
    const householdId = formData.get("householdId");
    const file = formData.get("file");
    if (typeof householdId !== "string" || !householdId || !(file instanceof File)) throw new Error("Pilih rumah tangga dan lampiran yang valid");
    return { success: true, data: await saveAttachment(householdId, file) };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Gagal mengunggah lampiran" };
  }
}
