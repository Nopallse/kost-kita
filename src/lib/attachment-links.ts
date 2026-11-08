/** Links displayed with uploaded evidence may be private attachment routes or HTTP(S) URLs. */
export function attachmentLink(value: string | null | undefined): string | null {
  if (!value) return null;
  if (/^\/api\/attachments\/[a-zA-Z0-9_-]+$/.test(value)) return value;
  try { const url = new URL(value); return url.protocol === "https:" || url.protocol === "http:" ? url.href : null; }
  catch { return null; }
}
