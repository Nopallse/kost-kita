"use client";

import { NavigationLink as Link, useNavigationPathname } from "./dashboard-navigation";
import { signOut } from "next-auth/react";
import { Button } from "@/components/ui/button";
import {
  LayoutDashboard,
  Receipt,
  Scale,
  HandCoins,
  BarChart3,
  Home,
  LogOut,
  User as UserIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { HouseholdSwitcher, type HouseholdOption } from "./household-switcher";

interface DashboardNavProps {
  households: HouseholdOption[];
  activeHouseholdId?: string;
  user: {
    name?: string | null;
    email?: string | null;
  };
}

export function DashboardNav({ user, households, activeHouseholdId }: DashboardNavProps) {
  const pathname = useNavigationPathname();

  const navItems = [
    { href: "/dashboard", label: "Ikhtisar", icon: LayoutDashboard },
    { href: "/transactions", label: "Transaksi", icon: Receipt },
    { href: "/balances", label: "Saldo & Utang", icon: Scale },
    { href: "/settlements", label: "Pelunasan", icon: HandCoins },
    { href: "/reports", label: "Laporan", icon: BarChart3 },
    { href: "/household", label: "Rumah Tangga", icon: Home },
  ];

  const links = navItems.map((item) => {
    const Icon = item.icon;
    const isActive = item.href === "/dashboard" ? pathname === "/dashboard" : pathname.startsWith(item.href);
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={isActive ? "page" : undefined}
        className={cn(
          "flex shrink-0 items-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700",
          isActive ? "bg-stone-100 text-stone-900 font-semibold" : "text-stone-600 hover:text-stone-900 hover:bg-stone-50"
        )}
      >
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{item.label}</span>
      </Link>
    );
  });

  return (
    <header className="border-b border-stone-200 bg-white sticky top-0 z-20">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
        <div className="flex items-center space-x-6">
          <Link href="/dashboard" className="flex items-center space-x-2.5">
            <div className="h-7 w-7 rounded bg-emerald-800 flex items-center justify-center text-white text-xs font-bold">
              K
            </div>
            <span className="font-semibold text-stone-900 tracking-tight text-base">
              KostKita
            </span>
          </Link>

          <nav aria-label="Navigasi utama" className="hidden lg:flex items-center space-x-1">{links}</nav>
        </div>

        <div className="flex items-center space-x-3">
          <div className="hidden sm:flex items-center space-x-2 text-xs text-stone-600">
            <UserIcon className="h-3.5 w-3.5 text-stone-400" />
            <span className="max-w-28 truncate font-medium text-stone-800">
              {user.name || user.email?.split("@")[0]}
            </span>
          </div>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => signOut({ callbackUrl: "/login" })}
            className="text-stone-500 hover:text-stone-900 hover:bg-stone-100 h-8 px-2"
            title="Keluar"
            aria-label="Keluar"
          >
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </div>
      <nav aria-label="Navigasi utama" className="flex lg:hidden gap-1 overflow-x-auto px-4 pb-3">{links}</nav>
      <HouseholdSwitcher households={households} activeHouseholdId={activeHouseholdId} />
    </header>
  );
}
