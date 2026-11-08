import { chromium, test, expect } from "@playwright/test";
import { seedHouseholds, testDb, TEST_PASSWORD } from "../helpers/postgres-fixture";

test.use({ serviceWorkers: "allow" });
test.afterAll(async () => { await testDb.$disconnect(); });

test("manifest dan ikon PWA tersedia tanpa login", async ({ page, request, baseURL }, testInfo) => {
  await page.goto("/login");
  const manifestLink = page.locator('link[rel="manifest"]');
  await expect(manifestLink).toHaveAttribute("href", "/manifest.webmanifest");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#2D6A4F");
  await expect(page.locator('meta[name="mobile-web-app-capable"]')).toHaveAttribute("content", "yes");
  await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute("content", "KostKita");
  await expect(page.locator('meta[name="apple-mobile-web-app-status-bar-style"]')).toHaveAttribute("content", "default");

  const response = await request.get("/manifest.webmanifest", { maxRedirects: 0 });
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("application/manifest+json");
  const manifest = await response.json();
  expect(manifest).toMatchObject({
    id: "/", name: "KostKita", short_name: "KostKita",
    start_url: "/", scope: "/", display: "standalone",
    prefer_related_applications: false,
  });
  expect(manifest.icons).toEqual(expect.arrayContaining([
    expect.objectContaining({ sizes: "192x192", type: "image/png" }),
    expect.objectContaining({ sizes: "512x512", type: "image/png" }),
    expect.objectContaining({ sizes: "512x512", type: "image/png", purpose: "maskable" }),
  ]));

  const appleIcon = await page.locator('link[rel="apple-touch-icon"]').getAttribute("href");
  expect(appleIcon).toBe("/icons/apple-touch-icon.png");
  const icons: { src: string; sizes: string }[] = [
    ...manifest.icons,
    { src: appleIcon!, sizes: "180x180" },
  ];
  for (const icon of icons) {
    const iconResponse = await request.get(icon.src, { maxRedirects: 0 });
    expect(iconResponse.status()).toBe(200);
    if (icon.sizes === "any") {
      expect(iconResponse.headers()["content-type"]).toContain("image/svg+xml");
      continue;
    }
    expect(iconResponse.headers()["content-type"]).toContain("image/png");
    const dimensions = await page.evaluate(async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      return `${image.naturalWidth}x${image.naturalHeight}`;
    }, icon.src);
    expect(dimensions).toBe(icon.sizes);
  }

  // Installation is disabled in Playwright's default incognito context.
  // Check the real install criteria in an isolated, non-incognito profile.
  const { channel, deviceScaleFactor, hasTouch, isMobile, userAgent, viewport } = testInfo.project.use;
  const installationContext = await chromium.launchPersistentContext(testInfo.outputPath("installation-profile"), {
    channel, deviceScaleFactor, hasTouch, isMobile, userAgent, viewport, headless: true,
  });
  try {
    const installPage = await installationContext.newPage();
    await installPage.goto(new URL("/login", baseURL).href);
    const client = await installationContext.newCDPSession(installPage);
    const parsed = await client.send("Page.getAppManifest");
    expect(parsed.url).toBe(new URL("/manifest.webmanifest", baseURL).href);
    expect(parsed.errors).toEqual([]);
    const installability = await client.send("Page.getInstallabilityErrors");
    expect(installability.installabilityErrors).toEqual([]);
  } finally {
    await installationContext.close();
  }
});

test("aset PWA publik tidak membuka akses rute privat", async ({ request }) => {
  for (const pathname of ["/dashboard", "/transactions", "/api/export", "/api/attachments/private", "/manifest.webmanifest/private", "/sw.js/private", "/offline.html/private", "/icon.svg/private", "/apple-touch-icon.png/private", "/icons-private"]) {
    const response = await request.get(pathname, { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    expect(new URL(response.headers().location).pathname).toBe("/login");
  }
});

test("offline menampilkan fallback dan cache tidak menyimpan data keuangan privat", async ({ page, context }) => {
  const fixture = await seedHouseholds();
  const title = "Belanja privat tidak boleh di-cache";
  await testDb.transaction.create({ data: {
    householdId: fixture.houseA.id, creatorMemberId: fixture.aliceMember.id, title, totalAmount: 65000n,
    items: { create: { name: title, quantity: 1, unitPrice: 65000n, subtotal: 65000n, splitType: "PERSONAL",
      allocations: { create: { memberId: fixture.aliceMember.id, amount: 65000n } } } },
    payments: { create: { memberId: fixture.aliceMember.id, amount: 65000n } },
  } });
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(fixture.alice.email);
  await page.getByLabel("Kata Sandi", { exact: true }).fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await page.goto("/transactions");
  await expect(page.getByText(title, { exact: true })).toBeVisible();
  await page.getByRole("navigation", { name: "Navigasi utama" }).getByRole("link", { name: "Laporan", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Laporan bulanan", exact: true })).toBeVisible();
  expect(await page.evaluate(async () => (await fetch("/api/export")).status)).toBe(200);
  const cachedPaths = await page.evaluate(async () => {
    const stores = await Promise.all((await caches.keys()).filter((key) => key.startsWith("kostkita-")).map((key) => caches.open(key)));
    return (await Promise.all(stores.map((cache) => cache.keys()))).flat().map((request) => new URL(request.url).pathname);
  });
  expect(cachedPaths).toContain("/offline.html");
  expect(cachedPaths.every((pathname) => pathname === "/offline.html" || pathname.startsWith("/icons/") || pathname.startsWith("/_next/static/"))).toBe(true);
  try {
    await context.setOffline(true);
    await page.goto("/transactions");
    await expect(page.getByRole("heading", { name: "Tidak Ada Koneksi Internet", exact: true })).toBeVisible();
    await expect(page.getByText(title, { exact: true })).toHaveCount(0);
  } finally { await context.setOffline(false); }
});
