import { createHash, timingSafeEqual } from "node:crypto";
import type { Household, HouseholdMember, Role } from "@prisma/client";
import { prisma } from "@/lib/db";

export interface McpAuthResult {
  ok: boolean;
  status: number;
  message?: string;
}

export interface McpHouseholdContext {
  user: {
    id: string;
    name: string | null;
    email: string;
  };
  membership: Pick<HouseholdMember, "id" | "householdId" | "userId" | "nickname" | "isActive"> & {
    role: Role;
  };
  household: Pick<Household, "id" | "name" | "currency">;
}

function sha256Buffer(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/**
 * Verifies Authorization: Bearer <API_KEY> against process.env.MCP_API_KEY
 * using constant-time comparison.
 */
export function verifyMcpApiKey(
  authorizationHeader: string | null,
  expectedApiKey: string | undefined = process.env.MCP_API_KEY
): McpAuthResult {
  const configuredKey = expectedApiKey?.trim();
  if (!configuredKey) {
    return {
      ok: false,
      status: 401,
      message: "Unauthorized: MCP_API_KEY belum dikonfigurasi di server.",
    };
  }

  if (!authorizationHeader) {
    return {
      ok: false,
      status: 401,
      message: "Unauthorized: Header Authorization: Bearer <API_KEY> wajib disertakan.",
    };
  }

  const match = authorizationHeader.match(/^Bearer\s+(.+)$/i);
  const providedKey = match?.[1]?.trim();
  if (!providedKey) {
    return {
      ok: false,
      status: 401,
      message: "Unauthorized: Format header harus Authorization: Bearer <API_KEY>.",
    };
  }

  const isMatch = timingSafeEqual(sha256Buffer(providedKey), sha256Buffer(configuredKey));
  if (!isMatch) {
    return {
      ok: false,
      status: 401,
      message: "Unauthorized: API key tidak valid.",
    };
  }

  return { ok: true, status: 200 };
}

/**
 * Resolves the existing KostKita user and active household bound to MCP_API_KEY.
 * Mapping is configured via MCP_USER_ID or MCP_USER_EMAIL (and optional MCP_HOUSEHOLD_ID).
 */
export async function resolveMcpContext(env: NodeJS.ProcessEnv = process.env): Promise<McpHouseholdContext> {
  const userId = env.MCP_USER_ID?.trim();
  const userEmail = env.MCP_USER_EMAIL?.trim();
  const householdId = env.MCP_HOUSEHOLD_ID?.trim();

  if (!userId && !userEmail) {
    throw new Error(
      "Konfigurasi pemilik MCP API key belum diatur. Set environment variable MCP_USER_EMAIL atau MCP_USER_ID."
    );
  }

  const user = userId
    ? await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, name: true, email: true },
      })
    : await prisma.user.findFirst({
        where: { email: { equals: userEmail!, mode: "insensitive" } },
        select: { id: true, name: true, email: true },
      });

  if (!user) {
    throw new Error(
      userId
        ? `User dengan MCP_USER_ID="${userId}" tidak ditemukan di database.`
        : `User dengan MCP_USER_EMAIL="${userEmail}" tidak ditemukan di database.`
    );
  }

  const memberships = await prisma.householdMember.findMany({
    relationLoadStrategy: "join",
    where: { userId: user.id, isActive: true },
    include: {
      household: {
        select: { id: true, name: true, currency: true },
      },
    },
    orderBy: [{ joinedAt: "asc" }, { id: "asc" }],
  });

  if (memberships.length === 0) {
    throw new Error(`User "${user.email}" tidak memiliki keanggotaan household yang aktif.`);
  }

  const activeMembership = householdId
    ? memberships.find((m) => m.householdId === householdId)
    : memberships[0];

  if (!activeMembership) {
    throw new Error(
      `User "${user.email}" bukan anggota aktif dari household dengan MCP_HOUSEHOLD_ID="${householdId}".`
    );
  }

  return {
    user,
    membership: {
      id: activeMembership.id,
      householdId: activeMembership.householdId,
      userId: activeMembership.userId,
      role: activeMembership.role,
      nickname: activeMembership.nickname,
      isActive: activeMembership.isActive,
    },
    household: activeMembership.household,
  };
}
