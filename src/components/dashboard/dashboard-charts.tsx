"use client";

import dynamic from "next/dynamic";

function ChartSkeleton() {
  return (
    <div
      className="h-64 w-full animate-pulse rounded-md bg-stone-100/80"
      aria-hidden="true"
    />
  );
}

export const LazySpendingChart = dynamic(
  () => import("./spending-chart").then((mod) => mod.SpendingChart),
  { ssr: false, loading: ChartSkeleton }
);

export const LazySharedVsPersonalChart = dynamic(
  () =>
    import("./shared-vs-personal-chart").then(
      (mod) => mod.SharedVsPersonalChart
    ),
  { ssr: false, loading: ChartSkeleton }
);
