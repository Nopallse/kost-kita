import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";
import { requireHouseholdMember } from "@/lib/auth-guard";

export const MAX_ATTACHMENT_SIZE = 2 * 1024 * 1024;

export function detectAttachmentType(bytes: Uint8Array): string | null {
  const buffer = Buffer.from(bytes);
  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255) return "image/jpeg";
  if (buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (buffer.toString("ascii", 0, 5) === "%PDF-") return "application/pdf";
  return null;
}

export async function saveAttachment(householdId: string, file: File) {
  const { user, membership } = await requireHouseholdMember(householdId);
  if (file.size === 0 || file.size > MAX_ATTACHMENT_SIZE) throw new Error("Lampiran harus berukuran 1 byte sampai 2 MB");
  const content = new Uint8Array(await file.arrayBuffer());
  const mimeType = detectAttachmentType(content);
  if (!mimeType) throw new Error("Gunakan file PNG, JPG, WEBP, atau PDF yang valid");
  const fileName = file.name.replace(/[\r\n\\/]/g, "_").slice(0, 150) || "bukti";
  return prisma.$transaction(async (tx) => {
    const attachment = await tx.attachment.create({ data: { householdId, uploaderMemberId: membership.id, fileName, mimeType, size: content.length,
      sha256: createHash("sha256").update(content).digest("hex"), content } });
    await tx.auditLog.create({ data: { householdId, entityType: "ATTACHMENT", entityId: attachment.id, action: "UPLOAD", actorUserId: user.id,
      metadata: { fileName, mimeType, size: content.length } } });
    return { id: attachment.id, fileName, url: `/api/attachments/${attachment.id}` };
  });
}
