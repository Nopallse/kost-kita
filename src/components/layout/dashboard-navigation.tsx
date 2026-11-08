"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, useContext, useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { PageSkeleton } from "./page-skeleton";

type NavigationState = {
  pathname: string;
  pending: boolean;
  beginNavigation: (href: string, scroll: boolean) => void;
};

const NavigationContext = createContext<NavigationState | null>(null);

function routeKey(href: string) {
  const [pathname, query] = href.split("#")[0].split("?");
  const search = new URLSearchParams(query).toString();
  return pathname + (search ? `?${search}` : "");
}

export function DashboardNavigationProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const currentRoute = routeKey(`${pathname}?${searchParams.toString()}`);
  const [navigation, setNavigation] = useState<{ from: string; to: string } | null>(null);
  // Once any route commits, its native loading boundary or content takes over.
  const navigating = navigation?.from === currentRoute && navigation.to !== currentRoute;
  const destination = navigating ? navigation.to : currentRoute;

  useEffect(() => { setNavigation(null); }, [currentRoute]);
  useEffect(() => {
    const cancelNavigation = () => setNavigation(null);
    window.addEventListener("popstate", cancelNavigation);
    return () => window.removeEventListener("popstate", cancelNavigation);
  }, []);

  return <NavigationContext.Provider value={{
    pathname: destination.split("?")[0],
    pending: navigating,
    beginNavigation: (href, scroll) => {
      const to = routeKey(href);
      if (scroll && to !== currentRoute) window.scrollTo(0, 0);
      setNavigation({ from: currentRoute, to });
    },
  }}>{children}</NavigationContext.Provider>;
}

type NavigationLinkProps = Omit<ComponentProps<typeof Link>, "href" | "onNavigate"> & { href: string };

export function NavigationLink({ href, ...props }: NavigationLinkProps) {
  const navigation = useContext(NavigationContext);
  return <Link {...props} href={href} onNavigate={() => {
    if (!navigation || !href.startsWith("/") || href.startsWith("//")) return;
    // Let Next's Link own navigation, prefetching, scroll, and cancellation.
    navigation.beginNavigation(href, props.scroll !== false);
  }} />;
}

export function useNavigationPathname() {
  const pathname = usePathname();
  return useContext(NavigationContext)?.pathname ?? pathname;
}

export function DashboardPageContent({ children }: { children: ReactNode }) {
  const navigation = useContext(NavigationContext);
  const pending = navigation?.pending ?? false;
  return <div className="relative">
    {/* Preserve layout: display:none can stall same-route navigation on mobile. */}
    <div
      style={pending ? { visibility: "hidden" } : undefined}
      aria-hidden={pending || undefined}
      inert={pending || undefined}
    >{children}</div>
    {pending && <div className="absolute inset-0"><PageSkeleton pathname={navigation?.pathname} /></div>}
  </div>;
}
