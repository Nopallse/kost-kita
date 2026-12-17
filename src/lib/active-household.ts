import { cache } from "react";
import { cookies } from "next/headers";
import { prisma } from "@/lib/db";

export const ACTIVE_HOUSEHOLD_COOKIE = "kostkita-household";

/** A cookie selects context; the user's active memberships always authorize it. */
export const getHouseholdContext = cache(async (userId: string) => {
  const memberships = await prisma.householdMember.findMany({
    relationLoadStrategy: "join",
    where: { userId, isActive: true },
    include: { household: true },
    orderBy: [{ joinedAt: "asc" }, { id: "asc" }],
  });
  const selectedId = (await cookies()).get(ACTIVE_HOUSEHOLD_COOKIE)?.value;
  const activeMembership = memberships.find((membership) => membership.householdId === selectedId)
    ?? memberships[0]
    ?? null;

  return { memberships, activeMembership };
});

export async function setActiveHouseholdCookie(householdId: string): Promise<void> {
  (await cookies()).set(ACTIVE_HOUSEHOLD_COOKIE, householdId, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
}
