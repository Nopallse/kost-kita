import { describe, expect, it } from "vitest";
import { attachmentLink } from "@/lib/attachment-links";
import { createSettlementSchema } from "@/schemas/settlement";

describe("Uploaded evidence links", () => {
  it("permits private attachment routes and HTTP(S) links", () => {
    expect(attachmentLink("/api/attachments/file-id")).toBe("/api/attachments/file-id");
    expect(attachmentLink("https://example.test/proof.png")).toBe("https://example.test/proof.png");
  });
  it.each(["javascript:alert(1)", "data:text/html,test", "file:///private/file"])("rejects executable or local proof URL %s", (proofUrl) => {
    expect(attachmentLink(proofUrl)).toBeNull();
    expect(createSettlementSchema.safeParse({ householdId: "h1", payeeMemberId: "m1", amount: 1, proofUrl }).success).toBe(false);
  });
});
