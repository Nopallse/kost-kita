import { test, expect, type Page } from "@playwright/test";
import { seedHouseholds, testDb, TEST_PASSWORD } from "../helpers/postgres-fixture";

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Kata Sandi", { exact: true }).fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

async function expectPrivateTransactionHidden(page: Page, transactionId: string, title: string) {
  const response = await page.request.get(`/transactions/${transactionId}`);
  // A streamed loading shell can send 200 before Next renders notFound().
  // Verify the final denial and absence of private data, not only the status.
  expect([200, 404]).toContain(response.status());
  const html = await response.text();
  expect(html).toContain("Buku kas tidak menemukan entri ini");
  expect(html).not.toContain(title);
  expect(html).toContain('name="robots" content="noindex"');
}
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ioAAAAASUVORK5CYII=", "base64");

test.afterAll(async () => { await testDb.$disconnect(); });

test("paginasi dan jumlah transaksi tetap tepat dengan beberapa item dan pembayar", async ({ page }) => {
  const fixture = await seedHouseholds();
  const purchase = (title: string, householdId = fixture.houseA.id, memberId = fixture.aliceMember.id) => testDb.transaction.create({ data: {
    householdId, creatorMemberId: memberId, title, date: new Date("2026-11-07T00:00:00Z"), totalAmount: 101n,
    items: { create: [50n, 51n].map((amount) => ({
      name: "Item paginasi", quantity: 1, unitPrice: amount, subtotal: amount, splitType: "PERSONAL",
      allocations: { create: { memberId, amount } },
    })) },
    payments: { create: householdId === fixture.houseA.id
      ? [{ memberId: fixture.aliceMember.id, amount: 60n }, { memberId: fixture.bobMember.id, amount: 41n }]
      : [{ memberId, amount: 101n }] },
  } });
  await Promise.all(Array.from({ length: 22 }, (_, index) => purchase(`Paginasi uji ${index}`)));
  await purchase("Tidak cocok filter");
  await purchase("Paginasi uji household lain", fixture.houseB.id, fixture.houseB.members.find((member) => member.userId === fixture.alice.id)!.id);
  await login(page, fixture.alice.email);
  await page.goto("/transactions?q=Paginasi+uji");
  await expect(page.getByText("22 transaksi · halaman 1 dari 2", { exact: true })).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(20);
  await expect(page.locator("tbody tr").first()).toContainText("2 item");
  await expect(page.locator("tbody tr").first()).toContainText("Alice");
  await expect(page.locator("tbody tr").first()).toContainText("Budi");
  await expect(page.getByRole("table").locator("tbody")).not.toContainText("household lain");
  await page.getByRole("link", { name: "Berikutnya", exact: true }).click();
  await expect(page.getByText("22 transaksi · halaman 2 dari 2", { exact: true })).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await page.goto("/transactions?status=INVALID");
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  await expect(page.getByText("0 transaksi · halaman 1 dari 1", { exact: true })).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(0);
});

test("catat belanja, periksa saldo, edit dengan riwayat versi", async ({ page }, testInfo) => {
  const fixture = await seedHouseholds();
  await login(page, fixture.alice.email);
  await page.goto("/transactions/new");
  await page.getByLabel("Judul transaksi", { exact: true }).fill("Belanja dapur E2E");
  await page.getByLabel("Nama item 1", { exact: true }).fill("Beras");
  await page.getByLabel("Harga satuan 1 (Rp)", { exact: true }).fill("100000");
  await page.getByLabel("Kategori", { exact: true }).selectOption(fixture.category.id);
  await page.getByText("Lampirkan bukti saja (opsional)", { exact: true }).click();
  await page.getByLabel("Lampiran struk", { exact: true }).setInputFiles({ name: "receipt.png", mimeType: "image/png", buffer: png });
  await expect(page.getByRole("link", { name: "receipt.png" })).toBeVisible();
  await page.getByRole("button", { name: "Periksa pembagian dan saldo", exact: true }).click();
  await expect(page.getByRole("region", { name: "Pratinjau saldo" })).toContainText("50.000");
  await page.screenshot({ path: testInfo.outputPath("transaction-review.png"), fullPage: true });
  await page.getByRole("button", { name: "Simpan transaksi", exact: true }).click();
  await expect(page).toHaveURL(/\/transactions\/[^/]+$/);
  await expect(page.getByRole("heading", { name: "Belanja dapur E2E", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Lihat struk", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Edit transaksi", exact: true }).click();
  await page.getByLabel("Harga satuan 1 (Rp)", { exact: true }).fill("120000");
  await page.getByLabel("Dibayar 1 (Rp)", { exact: true }).fill("120000");
  await page.getByLabel("Pembagian item 1", { exact: true }).selectOption("PERSONAL");
  await page.getByLabel("Penanggung jawab item 1", { exact: true }).selectOption(fixture.bobMember.id);
  await page.getByRole("button", { name: "Periksa pembagian dan saldo", exact: true }).click();
  await expect(page.getByRole("region", { name: "Pratinjau saldo" })).toContainText("120.000");
  await page.getByRole("button", { name: "Simpan perubahan", exact: true }).click();
  await expect(page).toHaveURL(/\/transactions\/[^/]+$/);
  await expect(page.getByText("Versi 2", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Lihat riwayat versi", exact: true }).click();
  await expect(page.locator("summary").filter({ hasText: "Versi 1" })).toContainText("100.000");
  await expect(page.locator("summary").filter({ hasText: "Versi 2" })).toContainText("120.000");
  const width = await page.evaluate(() => ({ content: document.documentElement.scrollWidth, viewport: innerWidth }));
  expect(width.content).toBeLessThanOrEqual(width.viewport);
  await page.screenshot({ path: testInfo.outputPath("transaction-history.png"), fullPage: true });
});

test("Admin menyelesaikan saldo anggota keluar dengan bukti dan konfirmasi", async ({ page }, testInfo) => {
  const fixture = await seedHouseholds();
  await testDb.transaction.create({ data: { householdId: fixture.houseA.id, creatorMemberId: fixture.aliceMember.id, title: "Pengeluaran historis Citra", date: new Date("2026-11-07T00:00:00+07:00"), totalAmount: 80000n,
    items: { create: { name: "Belanja Citra", quantity: 1, unitPrice: 80000n, subtotal: 80000n, splitType: "PERSONAL", allocations: { create: { memberId: fixture.formerMember.id, amount: 80000n } } } },
    payments: { create: { memberId: fixture.aliceMember.id, amount: 80000n } } } });
  await login(page, fixture.alice.email);
  await page.goto("/household/departures");
  await expect(page.getByRole("heading", { name: /Citra/ })).toBeVisible();
  await page.getByRole("button", { name: "Catat pelunasan", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Catat transfer pelunasan" });
  await expect(dialog.getByLabel("Pengirim dana", { exact: true })).toHaveValue(fixture.formerMember.id);
  await dialog.getByLabel("Bukti transfer", { exact: true }).setInputFiles({ name: "proof.png", mimeType: "image/png", buffer: png });
  await expect(dialog.getByRole("link", { name: "proof.png" })).toBeVisible();
  await dialog.getByRole("button", { name: "Ajukan Pelunasan", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await page.goto("/settlements");
  await expect(page.getByRole("link", { name: "Lihat bukti transfer", exact: true })).toBeVisible();
  page.once("dialog", (confirmation) => confirmation.accept());
  await page.getByRole("button", { name: "Konfirmasi Masuk", exact: true }).click();
  await expect(page.getByRole("button", { name: "Konfirmasi Masuk", exact: true })).not.toBeVisible();
  await page.goto("/household/departures");
  await expect(page.getByText("Saldo sudah seimbang.", { exact: true })).toBeVisible();
  expect((await testDb.householdMember.findUniqueOrThrow({ where: { id: fixture.formerMember.id } })).isActive).toBe(false);
  await page.screenshot({ path: testInfo.outputPath("former-member-settled.png"), fullPage: true });
});

test("household aktif membatasi pencarian, laporan, ekspor dan detail", async ({ page, browser }, testInfo) => {
  const fixture = await seedHouseholds();
  const purchase = async (householdId: string, creatorMemberId: string, title: string, amount: bigint) => testDb.transaction.create({ data: { householdId, creatorMemberId, title, date: new Date("2026-11-07T00:00:00+07:00"), totalAmount: amount,
    items: { create: { name: title, quantity: 1, unitPrice: amount, subtotal: amount, splitType: "PERSONAL", allocations: { create: { memberId: creatorMemberId, amount } } } }, payments: { create: { memberId: creatorMemberId, amount } } } });
  const rowA = await purchase(fixture.houseA.id, fixture.aliceMember.id, "Belanja khusus rumah A", 100000n);
  await purchase(fixture.houseB.id, fixture.houseB.members.find((member) => member.userId === fixture.alice.id)!.id, "Belanja khusus rumah B", 200000n);
  await login(page, fixture.alice.email);
  await page.goto("/transactions");
  await page.getByLabel("Cari transaksi atau item", { exact: true }).fill("khusus rumah A");
  await page.getByRole("button", { name: "Terapkan filter", exact: true }).click();
  await expect(page.getByText("Belanja khusus rumah A", { exact: true })).toBeVisible();
  await expect(page.getByText("Belanja khusus rumah B", { exact: true })).not.toBeVisible();
  await page.getByLabel("Rumah tangga aktif", { exact: true }).selectOption(fixture.houseB.id);
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/reports?month=2026-11");
  await expect(page.getByRole("heading", { name: "Laporan bulanan", exact: true })).toBeVisible();
  const download = await page.request.get("/api/export?month=2026-11&status=CONFIRMED");
  const csv = await download.text();
  expect(csv).toContain("Belanja khusus rumah B"); expect(csv).not.toContain("Belanja khusus rumah A");
  await expectPrivateTransactionHidden(page, rowA.id, "Belanja khusus rumah A");
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await login(otherPage, fixture.outsider.email);
  await expectPrivateTransactionHidden(otherPage, rowA.id, "Belanja khusus rumah A");
  await other.close();
  await expect(page.getByRole("link", { name: "Pelunasan", exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("monthly-report.png"), fullPage: true });
});

test("pengirim mengajukan pelunasan parsial dan penerima mengonfirmasi", async ({ page, browser }, testInfo) => {
  const fixture = await seedHouseholds();
  await testDb.transaction.create({ data: { householdId: fixture.houseA.id, creatorMemberId: fixture.aliceMember.id, title: "Belanja bersama", totalAmount: 100000n,
    items: { create: { name: "Beras", quantity: 1, unitPrice: 100000n, subtotal: 100000n, splitType: "SHARED", allocations: { create: [{ memberId: fixture.aliceMember.id, amount: 50000n }, { memberId: fixture.bobMember.id, amount: 50000n }] } } },
    payments: { create: { memberId: fixture.aliceMember.id, amount: 100000n } } } });
  await login(page, fixture.bob.email);
  await page.goto("/balances");
  await expect(page.getByText(/-Rp\s*50\.000/).first()).toBeVisible();
  await page.getByRole("button", { name: "Bayar Sekarang", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Catat transfer pelunasan" });
  await dialog.getByLabel("Nominal Transfer (Rp)", { exact: true }).fill("25000");
  await dialog.getByRole("button", { name: "Ajukan Pelunasan", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByText(/-Rp\s*50\.000/).first()).toBeVisible();
  const recipient = await browser.newContext();
  const alicePage = await recipient.newPage();
  await login(alicePage, fixture.alice.email);
  await alicePage.goto("/settlements");
  alicePage.once("dialog", (confirmation) => confirmation.accept());
  await alicePage.getByRole("button", { name: "Konfirmasi Masuk", exact: true }).click();
  await expect(alicePage.getByRole("button", { name: "Konfirmasi Masuk", exact: true })).not.toBeVisible();
  await page.goto("/balances");
  await expect(page.getByText(/-Rp\s*25\.000/).first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("partial-settlement.png"), fullPage: true });
  await recipient.close();
});
