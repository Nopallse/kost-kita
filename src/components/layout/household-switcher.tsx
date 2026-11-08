"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { switchHouseholdAction } from "@/actions/active-household";

export interface HouseholdOption {
  id: string;
  name: string;
}

export function HouseholdSwitcher({ households, activeHouseholdId }: {
  households: HouseholdOption[];
  activeHouseholdId?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  if (households.length === 0) return null;

  return (
    <div className="border-t border-stone-100 bg-stone-50/60">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <label htmlFor="active-household" className="text-xs text-stone-500">Rumah tangga aktif</label>
        <select
          id="active-household"
          value={activeHouseholdId ?? ""}
          disabled={pending}
          aria-busy={pending}
          aria-describedby={error ? "household-switch-error" : undefined}
          className="min-w-0 max-w-full sm:max-w-xs rounded-md border border-stone-200 bg-white py-1.5 pl-2 pr-7 text-xs font-medium text-stone-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 disabled:opacity-60"
          onChange={(event) => {
            const householdId = event.target.value;
            setError(null);
            startTransition(async () => {
              try {
                const result = await switchHouseholdAction(householdId);
                if (!result.success) {
                  setError(result.error || "Gagal mengganti rumah tangga");
                  return;
                }
                router.replace("/dashboard");
                router.refresh();
              } catch {
                setError("Tidak dapat mengganti rumah tangga. Silakan coba kembali.");
              }
            });
          }}
        >
          {households.map((household) => <option key={household.id} value={household.id}>{household.name}</option>)}
        </select>
        <span role="status" className="text-xs text-stone-500">{pending ? "Mengganti rumah tangga…" : ""}</span>
        {error && <p id="household-switch-error" role="alert" className="text-xs text-rose-800">{error}</p>}
      </div>
    </div>
  );
}
