import { prisma } from "@/lib/db";
import { requireAuth, requireHouseholdMember, AuthenticationError } from "@/lib/auth-guard";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAuth();
    const { id } = await params;
    const attachment = await prisma.attachment.findUnique({ where: { id } });
    if (!attachment) return new Response("Not found", { status: 404 });
    await requireHouseholdMember(attachment.householdId);

    const etag = `"${attachment.sha256}"`;
    if (request.headers.get("if-none-match") === etag) {
      return new Response(null, {
        status: 304,
        headers: {
          ETag: etag,
          "Cache-Control": "private, max-age=3600, immutable",
        },
      });
    }

    return new Response(new Uint8Array(attachment.content), { headers: {
      "Content-Type": attachment.mimeType,
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(attachment.fileName)}`,
      ETag: etag,
      "Cache-Control": "private, max-age=3600, immutable",
      "X-Content-Type-Options": "nosniff",
    } });
  } catch (error) {
    return new Response("Not found", { status: error instanceof AuthenticationError ? 401 : 404 });
  }
}
