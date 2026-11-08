import { Skeleton } from "@/components/ui/skeleton";

type LoadingVariant = "overview" | "transactions" | "balances" | "settlements" | "reports" | "household" | "form" | "detail" | "history";
type LoadingScreen = { title: string; label: string; eyebrow: string; variant: LoadingVariant };

const screens: Record<string, LoadingScreen> = {
  "/dashboard": { title: "Ikhtisar rumah tangga", label: "ikhtisar", eyebrow: "Buku kas bersama", variant: "overview" },
  "/transactions": { title: "Riwayat transaksi", label: "transaksi", eyebrow: "Buku kas", variant: "transactions" },
  "/transactions/new": { title: "Catat pengeluaran", label: "form transaksi", eyebrow: "Transaksi baru", variant: "form" },
  "/balances": { title: "Matriks Saldo & Utang", label: "saldo dan utang", eyebrow: "Buku kas & rekonsiliasi", variant: "balances" },
  "/settlements": { title: "Pelunasan", label: "pelunasan", eyebrow: "Transfer antaranggota", variant: "settlements" },
  "/reports": { title: "Laporan bulanan", label: "laporan", eyebrow: "Ringkasan pengeluaran", variant: "reports" },
  "/household": { title: "Rumah tangga", label: "rumah tangga", eyebrow: "Ruang bersama", variant: "household" },
  "/household/new": { title: "Buat rumah tangga", label: "form rumah tangga", eyebrow: "Ruang bersama", variant: "form" },
  "/household/join": { title: "Gabung rumah tangga", label: "form undangan", eyebrow: "Ruang bersama", variant: "form" },
  "/household/settings": { title: "Pengaturan rumah tangga", label: "pengaturan rumah tangga", eyebrow: "Ruang bersama", variant: "form" },
  "/household/departures": { title: "Pelunasan anggota keluar", label: "saldo anggota keluar", eyebrow: "Riwayat keanggotaan", variant: "balances" },
};

function screenFor(pathname: string): LoadingScreen {
  const path = pathname.split(/[?#]/)[0].replace(/\/$/, "");
  if (screens[path]) return screens[path];
  if (/^\/transactions\/[^/]+\/edit$/.test(path)) return { title: "Edit transaksi", label: "form perubahan transaksi", eyebrow: "Buku kas", variant: "form" };
  if (/^\/transactions\/[^/]+\/history$/.test(path)) return { title: "Riwayat perubahan", label: "riwayat transaksi", eyebrow: "Jejak buku kas", variant: "history" };
  if (/^\/transactions\/[^/]+$/.test(path)) return { title: "Detail transaksi", label: "detail transaksi", eyebrow: "Buku kas", variant: "detail" };
  return { title: "Halaman", label: "halaman", eyebrow: "KostKita", variant: "overview" };
}

function Metrics({ count = 4 }: { count?: number }) {
  return <div className={`grid grid-cols-1 gap-4 sm:grid-cols-2 ${count === 3 ? "lg:grid-cols-3" : "lg:grid-cols-4"}`}>
    {Array.from({ length: count }, (_, index) => <div key={index} className="space-y-4 rounded-lg border border-stone-200 bg-white p-5">
      <Skeleton className="h-3 w-28 max-w-full" />
      <Skeleton className="h-7 w-36 max-w-full" />
      <Skeleton className="h-2.5 w-24" />
    </div>)}
  </div>;
}

function Rows({ count = 4 }: { count?: number }) {
  return <div className="divide-y divide-stone-100 overflow-hidden rounded-lg border border-stone-200 bg-white">
    {Array.from({ length: count }, (_, index) => <div key={index} className="flex items-center justify-between gap-6 p-5">
      <div className="min-w-0 flex-1 space-y-3"><Skeleton className="h-3.5 w-2/3 max-w-64" /><Skeleton className="h-2.5 w-1/2 max-w-40" /></div>
      <Skeleton className="h-5 w-24 shrink-0" />
    </div>)}
  </div>;
}

function Table() {
  return <div className="overflow-hidden rounded-lg border border-stone-200 bg-white">
    <div className="grid grid-cols-3 gap-5 border-b border-stone-200 bg-stone-50 p-4 sm:grid-cols-5">
      {Array.from({ length: 5 }, (_, index) => <Skeleton key={index} className={`h-3 w-3/4 ${index > 2 ? "hidden sm:block" : ""}`} />)}
    </div>
    {Array.from({ length: 5 }, (_, row) => <div key={row} className="grid grid-cols-3 items-center gap-5 border-b border-stone-100 p-4 last:border-0 sm:grid-cols-5">
      <div className="space-y-3"><Skeleton className="h-3 w-full" /><Skeleton className="h-2.5 w-2/3" /></div>
      {Array.from({ length: 4 }, (_, column) => <Skeleton key={column} className={`h-3 w-full ${column > 1 ? "hidden sm:block" : ""}`} />)}
    </div>)}
  </div>;
}

function Filters() {
  return <div className="grid grid-cols-1 gap-4 rounded-lg border border-stone-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
    {Array.from({ length: 4 }, (_, index) => <div key={index} className="space-y-2.5"><Skeleton className="h-2.5 w-20" /><Skeleton className="h-10 w-full bg-stone-100" /></div>)}
  </div>;
}

function Chart() {
  return <div className="space-y-6 rounded-lg border border-stone-200 bg-white p-5">
    <div className="space-y-3"><Skeleton className="h-3.5 w-44 max-w-full" /><Skeleton className="h-2.5 w-32" /></div>
    <div className="flex h-44 items-end gap-3 border-b border-stone-100 px-2 sm:h-52 sm:gap-5">
      {[30, 45, 38, 66, 55, 78, 62, 86].map((height, index) => <Skeleton key={index} className="flex-1 rounded-b-none bg-stone-100" style={{ height: `${height}%` }} />)}
    </div>
    <div className="flex justify-between"><Skeleton className="h-2 w-10" /><Skeleton className="h-2 w-10" /><Skeleton className="h-2 w-10" /></div>
  </div>;
}

function Form() {
  return <div className="max-w-4xl space-y-5">
    <div className="space-y-4 rounded-lg border border-stone-200 bg-white p-5 sm:p-6">
      <Skeleton className="h-4 w-44" />
      <div className="grid gap-5 sm:grid-cols-2">{Array.from({ length: 6 }, (_, index) => <div key={index} className="space-y-2.5"><Skeleton className="h-3 w-24" /><Skeleton className="h-10 w-full bg-stone-100" /></div>)}</div>
    </div>
    <Rows count={2} />
    <div className="flex justify-end gap-3"><Skeleton className="h-10 w-24" /><Skeleton className="h-10 w-40" /></div>
  </div>;
}

function Body({ variant }: { variant: LoadingVariant }) {
  switch (variant) {
    case "transactions": return <><Filters /><Table /></>;
    case "balances": return <><Metrics count={3} /><Table /><Rows count={2} /></>;
    case "settlements": return <><Metrics count={3} /><div className="grid gap-5 lg:grid-cols-2"><Rows count={3} /><Rows count={3} /></div></>;
    case "reports": return <><Filters /><Metrics /><Chart /><Table /></>;
    case "household": return <><div className="grid gap-5 lg:grid-cols-2"><Rows count={2} /><Rows count={2} /></div><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map((index) => <div key={index} className="space-y-4 rounded-lg border border-stone-200 bg-white p-5"><Skeleton className="h-10 w-10 rounded-full" /><Skeleton className="h-4 w-32" /><Skeleton className="h-3 w-44 max-w-full" /></div>)}</div></>;
    case "form": return <Form />;
    case "detail": return <><Metrics count={3} /><div className="grid gap-5 lg:grid-cols-2"><Rows count={2} /><Rows count={2} /></div><Table /></>;
    case "history": return <Rows count={4} />;
    default: return <><Metrics /><div className="grid gap-5 lg:grid-cols-2"><Chart /><Rows count={4} /></div><Rows count={3} /></>;
  }
}

export function PageSkeleton({ pathname = "/" }: { pathname?: string }) {
  const screen = screenFor(pathname);
  return <section aria-label={`Memuat ${screen.label}`} aria-busy="true" className="space-y-6">
    <p role="status" className="sr-only">Memuat {screen.label}…</p>
    <header className="space-y-2 border-b border-stone-200 pb-5">
      <p className="text-xs font-medium uppercase tracking-wider text-stone-500">{screen.eyebrow}</p>
      <h1 className="text-2xl font-semibold tracking-tight text-stone-900">{screen.title}</h1>
      <Skeleton className="h-3 w-56 max-w-full" />
    </header>
    <div aria-hidden="true" className="space-y-6"><Body variant={screen.variant} /></div>
  </section>;
}

export function AppSkeleton() {
  return <div className="min-h-screen bg-[#FAF9F5]">
    <header className="border-b border-stone-200 bg-white"><div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6"><span className="font-semibold tracking-tight text-stone-900">KostKita</span><Skeleton className="h-7 w-24" /></div></header>
    <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6"><PageSkeleton /></main>
  </div>;
}
