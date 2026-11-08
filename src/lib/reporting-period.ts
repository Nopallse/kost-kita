export function jakartaMonth(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit" }).format(now).slice(0, 7);
}

export function validDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function jakartaDayBoundary(value: string, nextDay = false): Date {
  if (!validDateOnly(value)) throw new Error("Tanggal tidak valid");
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + (nextDay ? 1 : 0)) - 7 * 60 * 60 * 1000);
}

export function monthBounds(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !validDateOnly(`${month}-01`)) throw new Error("Bulan tidak valid");
  const [year, value] = month.split("-").map(Number);
  return { gte: jakartaDayBoundary(`${month}-01`), lt: new Date(Date.UTC(year, value, 1) - 7 * 60 * 60 * 1000) };
}
