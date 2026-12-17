import * as nextCache from "next/cache";

const BIGINT_TAG = "__kk_bigint__";
const DATE_TAG = "__kk_date__";

export function householdCacheTag(householdId: string): string {
  return `household:${householdId}`;
}

export function invalidateHouseholdCache(householdId: string): void {
  try {
    if (typeof nextCache.revalidateTag !== "function") return;
    nextCache.revalidateTag(householdCacheTag(householdId));
  } catch {
    // Ignore outside Next.js request/cache runtime or partial test mocks.
  }
}

function serializeValue(value: unknown): unknown {
  if (typeof value === "bigint") {
    return { [BIGINT_TAG]: value.toString() };
  }
  if (value instanceof Date) {
    return { [DATE_TAG]: value.toISOString() };
  }
  if (Array.isArray(value)) {
    return value.map(serializeValue);
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = serializeValue(v);
    }
    return out;
  }
  return value;
}

function deserializeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(deserializeValue);
  }
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (typeof record[BIGINT_TAG] === "string" && Object.keys(record).length === 1) {
      return BigInt(record[BIGINT_TAG]);
    }
    if (typeof record[DATE_TAG] === "string" && Object.keys(record).length === 1) {
      return new Date(record[DATE_TAG]);
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(record)) {
      out[k] = deserializeValue(v);
    }
    return out;
  }
  return value;
}

/**
 * Caches a household-scoped server read with BigInt/Date preservation and tag invalidation.
 * Falls back transparently to direct execution outside Next.js's incremental cache context.
 */
export async function cachedHouseholdQuery<T>(
  keyParts: string[],
  householdId: string,
  loader: () => Promise<T>,
  revalidateSeconds = 60
): Promise<T> {
  let unstableCacheFn: typeof nextCache.unstable_cache | undefined;
  try {
    if (typeof nextCache.unstable_cache === "function") {
      unstableCacheFn = nextCache.unstable_cache;
    }
  } catch {
    return loader();
  }

  if (!unstableCacheFn) {
    return loader();
  }

  const cachedFn = unstableCacheFn(
    async () => serializeValue(await loader()),
    keyParts,
    {
      tags: [householdCacheTag(householdId)],
      revalidate: revalidateSeconds,
    }
  );

  try {
    const raw = await cachedFn();
    return deserializeValue(raw) as T;
  } catch (error) {
    // Next.js throws when unstable_cache is invoked outside a Next.js request context (e.g. Vitest).
    if (
      error instanceof Error &&
      error.message.includes("incrementalCache")
    ) {
      return loader();
    }
    throw error;
  }
}
