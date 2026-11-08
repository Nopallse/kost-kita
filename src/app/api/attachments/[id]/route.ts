import { prisma } from "@/lib/db";
import { requireAuth, requireHouseholdMember, AuthenticationError } from "@/lib/auth-guard";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAuth();
    const { id } = await params;
    const metadata = await prisma.attachment.findUnique({ where: { id }, select: { householdId: true } });
    if (!metadata) return new Response("Not found", { status: 404 });
    await requireHouseholdMember(metadata.householdId);
    const attachment = await prisma.attachment.findUniqueOrThrow({ where: { id } });
    return new Response(new Uint8Array(attachment.content), { headers: {
      "Content-Type": attachment.mimeType,
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(attachment.fileName)}`,
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    } });
  } catch (error) {
    return new Response("Not found", { status: error instanceof AuthenticationError ? 401 : 404 });
  }
}
