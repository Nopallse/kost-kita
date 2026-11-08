import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { jakartaDayBoundary, validDateOnly } from "@/lib/reporting-period";

const date = z.string().refine((value) => !value || validDateOnly(value), "Tanggal filter tidak valid").default("");
export const transactionFiltersSchema = z.object({
  q: z.string().trim().max(100).default(""), from: date, to: date, categoryId: z.string().default(""), memberId: z.string().default(""),
  splitType: z.enum(["ALL", "SHARED", "PERSONAL", "CUSTOM"]).default("ALL"),
  status: z.enum(["ALL", "CONFIRMED", "VOIDED"]).default("ALL"), page: z.coerce.number().int().min(1).max(10000).default(1),
}).refine((value) => !value.from || !value.to || value.from <= value.to, "Tanggal mulai harus sebelum tanggal akhir");
export type TransactionFilters = z.infer<typeof transactionFiltersSchema>;

export function transactionWhere(householdId: string, filters: TransactionFilters): Prisma.TransactionWhereInput {
  const and: Prisma.TransactionWhereInput[] = [];
  if (filters.q) and.push({ OR: [{ title: { contains: filters.q, mode: "insensitive" } }, { notes: { contains: filters.q, mode: "insensitive" } }, { items: { some: { name: { contains: filters.q, mode: "insensitive" } } } }] });
  if (filters.memberId) and.push({ OR: [{ payments: { some: { memberId: filters.memberId } } }, { items: { some: { allocations: { some: { memberId: filters.memberId } } } } }] });
  if (filters.splitType !== "ALL") and.push({ items: { some: { splitType: filters.splitType } } });
  return { householdId, ...(and.length ? { AND: and } : {}), ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
    ...(filters.status !== "ALL" ? { status: filters.status } : {}),
    ...(filters.from || filters.to ? { date: { ...(filters.from ? { gte: jakartaDayBoundary(filters.from) } : {}), ...(filters.to ? { lt: jakartaDayBoundary(filters.to, true) } : {}) } } : {}) };
}
