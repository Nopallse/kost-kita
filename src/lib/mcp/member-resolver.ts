import type { Role } from "@prisma/client";

export interface ActiveHouseholdMemberRecord {
  id: string;
  userId: string;
  nickname: string | null;
  role: Role;
  isActive: boolean;
  user: {
    name: string | null;
    email: string;
  };
}

export function formatMemberDisplayName(member: Pick<ActiveHouseholdMemberRecord, "nickname" | "user">): string {
  return (
    member.nickname?.trim() ||
    member.user.name?.trim() ||
    member.user.email?.split("@")[0] ||
    "Anggota"
  );
}

function normalizeName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

export function resolveMemberByName(
  rawName: string,
  members: ActiveHouseholdMemberRecord[],
  householdName: string
): ActiveHouseholdMemberRecord {
  const validNames = members.map((member) => formatMemberDisplayName(member));
  const query = normalizeName(rawName);

  if (!query) {
    throw new Error(
      `Nama anggota tidak boleh kosong. Nama anggota yang valid di "${householdName}": ${validNames.join(", ")}.`
    );
  }

  // First try exact match against canonical display name
  const displayMatches = members.filter(
    (member) => normalizeName(formatMemberDisplayName(member)) === query
  );
  if (displayMatches.length === 1) {
    return displayMatches[0];
  }

  // Next try exact match against nickname, user.name, or email prefix
  const aliasMatches = members.filter((member) => {
    const candidates = [
      member.nickname,
      member.user.name,
      member.user.email?.split("@")[0],
    ].filter((value): value is string => Boolean(value && value.trim()));
    return candidates.some((candidate) => normalizeName(candidate) === query);
  });

  if (aliasMatches.length === 1) {
    return aliasMatches[0];
  }

  if (displayMatches.length > 1 || aliasMatches.length > 1) {
    const ambiguous = (displayMatches.length > 1 ? displayMatches : aliasMatches).map(
      (member) => `${formatMemberDisplayName(member)} (${member.user.email})`
    );
    throw new Error(
      `Nama anggota "${rawName}" cocok dengan lebih dari satu anggota: ${ambiguous.join(", ")}. Gunakan nama/nickname yang unik. Nama anggota yang valid: ${validNames.join(", ")}.`
    );
  }

  throw new Error(
    `Nama anggota "${rawName}" tidak ditemukan di household "${householdName}". Nama anggota yang valid: ${validNames.join(", ")}.`
  );
}
