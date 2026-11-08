import { createHash, randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

export function toJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value, (_, entry) => typeof entry === "bigint" ? entry.toString() : entry));
}

export function requestFingerprint(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(toJson(value))).digest("hex");
}

/** The reservation, financial records and audit commit together or all roll back. */
export async function runIdempotentMutation(input: {
  householdId: string;
  actorUserId: string;
  operation: string;
  key?: string;
  payload: unknown;
  entityId?: string;
}, operation: (tx: Prisma.TransactionClient, entityId: string) => Promise<void>): Promise<string> {
  const { householdId, actorUserId, operation: operationName } = input;
  const key = input.key ?? randomUUID();
  const requestHash = requestFingerprint(input.payload);
  const where = { householdId_actorUserId_operation_key: { householdId, actorUserId, operation: operationName, key } };
  const replay = async () => {
    const existing = await prisma.mutationRequest.findUnique({ where });
    if (!existing) return null;
    if (existing.requestHash !== requestHash) {
      throw new Error("Kunci permintaan sudah digunakan untuk data berbeda. Muat ulang formulir sebelum menyimpan.");
    }
    return existing.resultEntityId;
  };
  const existingId = await replay();
  if (existingId) return existingId;

  try {
    const entityId = input.entityId ?? randomUUID();
    await prisma.$transaction(async (tx) => {
      await tx.mutationRequest.create({ data: { householdId, actorUserId, operation: operationName, key, requestHash, resultEntityId: entityId } });
      await operation(tx, entityId);
    }, { timeout: 15000 });
    return entityId;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const replayedId = await replay();
      if (replayedId) return replayedId;
    }
    throw error;
  }
}
