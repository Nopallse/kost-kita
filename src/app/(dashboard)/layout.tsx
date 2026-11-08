import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import { DashboardNav } from "@/components/layout/dashboard-nav";
import { getHouseholdContext } from "@/lib/active-household";
import { DashboardNavigationProvider, DashboardPageContent } from "@/components/layout/dashboard-navigation";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();

  if (!session?.user?.id) {
    redirect("/login");
  }

  const { memberships, activeMembership } = await getHouseholdContext(session.user.id);

  return (
    <DashboardNavigationProvider>
    <div className="min-h-screen bg-[#FAF9F5] flex flex-col">
      <DashboardNav
        user={session.user}
        households={memberships.map(({ household }) => ({ id: household.id, name: household.name }))}
        activeHouseholdId={activeMembership?.householdId}
      />
      <main className="flex-1 max-w-6xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-8 pb-24 lg:pb-10">
        <DashboardPageContent>{children}</DashboardPageContent>
      </main>
      <footer className="hidden lg:block border-t border-stone-200/80 py-4 text-center text-xs text-stone-500">
        KostKita. Pengeluaran bersama yang jelas.
      </footer>
    </div>
    </DashboardNavigationProvider>
  );
}

