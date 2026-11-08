import { expect, test, type Page } from "@playwright/test";
import { seedHouseholds, testDb, TEST_PASSWORD } from "../helpers/postgres-fixture";

async function login(page: Page) {
  const fixture = await seedHouseholds();
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(fixture.alice.email);
  await page.getByLabel("Kata Sandi", { exact: true }).fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.locator("main [aria-busy='true']")).toHaveCount(0);
}

async function holdPage(page: Page, matches: (url: URL) => boolean) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  // Hold prefetches too, proving the UI responds even before prefetch completes.
  await page.route(matches, async (route) => {
    await gate;
    if (!page.isClosed()) await route.continue().catch(() => { /* An interrupted request can already be aborted. */ });
  });
  return release;
}

const destinations = [
  { href: "/dashboard", menu: "Ikhtisar", loading: "ikhtisar" },
  { href: "/transactions", menu: "Transaksi", loading: "transaksi" },
  { href: "/balances", menu: "Saldo & Utang", loading: "saldo dan utang" },
  { href: "/settlements", menu: "Pelunasan", loading: "pelunasan" },
  { href: "/reports", menu: "Laporan", loading: "laporan" },
  { href: "/household", menu: "Rumah Tangga", loading: "rumah tangga" },
];

test.afterAll(async () => { await testDb.$disconnect(); });

for (const destination of destinations) {
  test(`menu ${destination.menu} langsung menampilkan skeleton sebelum respons halaman`, async ({ page }, testInfo) => {
    if (destination.href === "/reports") await page.emulateMedia({ reducedMotion: "reduce" });
    await login(page);
    const release = await holdPage(page, (url) => url.pathname === destination.href);
    const initial = destination.href === "/dashboard" ? "/transactions" : "/dashboard";
    try {
      await page.goto(initial);
      await expect(page.locator("main [aria-busy='true']")).toHaveCount(0);
      const link = page.getByRole("navigation", { name: "Navigasi utama" }).getByRole("link", { name: destination.menu, exact: true });
      await link.click();

      // The response is still blocked here, so this cannot pass by loading data quickly.
      const loading = page.getByRole("region", { name: `Memuat ${destination.loading}`, exact: true });
      await expect(loading).toBeVisible({ timeout: 1500 });
      if (destination.href === "/reports") {
        await expect(loading.locator('[aria-hidden="true"]').first()).toHaveCSS("animation-name", "none");
      }
      await expect(link).toHaveAttribute("aria-current", "page");
      const width = await page.evaluate(() => ({ content: document.documentElement.scrollWidth, viewport: innerWidth }));
      expect(width.content).toBeLessThanOrEqual(width.viewport);
      if (["/transactions", "/reports"].includes(destination.href)) {
        await page.screenshot({ path: testInfo.outputPath(`${destination.href.slice(1)}-skeleton.png`), fullPage: true });
      }
      release();
      await expect(page).toHaveURL(new RegExp(`${destination.href}$`));
      await expect(page.locator("main [aria-busy='true']")).toHaveCount(0);
      await expect(link).toHaveAttribute("aria-current", "page");
    } finally { release(); }
  });
}

test("navigasi tetap bisa dialihkan saat halaman sebelumnya belum merespons", async ({ page }) => {
  await login(page);
  const release = await holdPage(page, (url) => url.pathname === "/reports");
  try {
    await page.goto("/dashboard");
    await expect(page.locator("main [aria-busy='true']")).toHaveCount(0);
    const menu = page.getByRole("navigation", { name: "Navigasi utama" });
    await menu.getByRole("link", { name: "Laporan", exact: true }).click();
    await expect(page.getByRole("region", { name: "Memuat laporan", exact: true })).toBeVisible();

    await menu.getByRole("link", { name: "Transaksi", exact: true }).click();
    await expect(page).toHaveURL(/\/transactions$/);
    await expect(page.locator("main [aria-busy='true']")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Riwayat transaksi", exact: true })).toBeVisible();
    await expect(menu.getByRole("link", { name: "Transaksi", exact: true })).toHaveAttribute("aria-current", "page");
  } finally { release(); }
});

test("perubahan filter melalui link memakai skeleton dan kembali sesuai history", async ({ page }) => {
  await login(page);
  const release = await holdPage(page, (url) => url.pathname === "/transactions" && !url.searchParams.has("q"));
  try {
    await page.goto("/transactions?q=beras");
    await expect(page.getByLabel("Cari transaksi atau item", { exact: true })).toHaveValue("beras");
    await page.getByRole("link", { name: "Reset", exact: true }).click();
    await expect(page.getByRole("region", { name: "Memuat transaksi", exact: true })).toBeVisible({ timeout: 1500 });
    release();
    await expect(page).toHaveURL(/\/transactions$/);
    await expect(page.getByLabel("Cari transaksi atau item", { exact: true })).toHaveValue("");
    await page.goBack();
    await expect(page).toHaveURL(/\/transactions\?q=beras$/);
    await expect(page.getByLabel("Cari transaksi atau item", { exact: true })).toHaveValue("beras");
  } finally { release(); }
});
