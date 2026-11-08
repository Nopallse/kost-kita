"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, useContext, useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { PageSkeleton } from "./page-skeleton";

type NavigationState = {
  pathname: string;
  pending: boolean;
  beginNavigation: (href: string) => void;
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
    beginNavigation: (href) => setNavigation({ from: currentRoute, to: routeKey(href) }),
  }}>{children}</NavigationContext.Provider>;
}

type NavigationLinkProps = Omit<ComponentProps<typeof Link>, "href" | "onNavigate"> & { href: string };

export function NavigationLink({ href, ...props }: NavigationLinkProps) {
  const navigation = useContext(NavigationContext);
  return <Link {...props} href={href} onNavigate={() => {
    if (!navigation || !href.startsWith("/") || href.startsWith("//")) return;
    // Let Next's Link own navigation, prefetching, scroll, and cancellation.
    // A separate router.push transition can leave mobile pagination pending.
    navigation.beginNavigation(href);
  }} />;
}

export function useNavigationPathname() {
  const pathname = usePathname();
  return useContext(NavigationContext)?.pathname ?? pathname;
}

export function DashboardPageContent({ children }: { children: ReactNode }) {
  const navigation = useContext(NavigationContext);
  const pending = navigation?.pending ?? false;
  return <>
    {/* Keep the router and form state mounted while showing immediate feedback. */}
    <div hidden={pending}>{children}</div>
    {pending && <PageSkeleton pathname={navigation?.pathname} />}
  </>;
}
