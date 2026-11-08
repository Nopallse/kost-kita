import { test, expect, type Page } from "@playwright/test";
import { seedHouseholds, testDb, TEST_PASSWORD } from "../helpers/postgres-fixture";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ioAAAAASUVORK5CYII=", "base64");
const photo = { name: "struk-belanja.png", mimeType: "image/png", buffer: png };

async function openTransaction(page: Page) {
  const fixture = await seedHouseholds();
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(fixture.alice.email);
  await page.getByLabel("Kata Sandi", { exact: true }).fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/transactions/new");
  return fixture;
}

test.afterAll(async () => { await testDb.$disconnect(); });

test("foto diperiksa sebelum diproses dan retry tidak menggandakan lampiran", async ({ page }, testInfo) => {
  const fixture = await openTransaction(page);
  const assistant = page.getByRole("region", { name: "Cara mencatat pengeluaran" });
  await expect(page.getByRole("radio", { name: "Foto struk", exact: true })).toBeChecked();
  await assistant.screenshot({ path: testInfo.outputPath("entry-photo-empty.png") });

  const title = page.getByLabel("Judul transaksi", { exact: true });
  await title.fill("Belanja yang sedang diisi");
  await page.getByLabel("Nama item 1", { exact: true }).fill("Beras");
  await page.getByLabel("Harga satuan 1 (Rp)", { exact: true }).fill("60000");
  await page.getByLabel("Pilih foto struk", { exact: true }).setInputFiles(photo);
  await expect(assistant.getByAltText("Pratinjau foto struk")).toBeVisible();
  await expect(assistant.getByText(photo.name, { exact: true })).toBeVisible();
  expect(await testDb.attachment.count({ where: { householdId: fixture.houseA.id } })).toBe(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await assistant.screenshot({ path: testInfo.outputPath("entry-photo-preview.png") });

  // Hold each action briefly so the form's busy state can be verified reliably.
  await page.route("**/transactions/new", async (route) => {
    if (route.request().method() === "POST") await new Promise((resolve) => setTimeout(resolve, 500));
    await route.continue();
  });
  await assistant.getByRole("button", { name: "Ganti rincian dari struk", exact: true }).click();
  await expect(title).toBeDisabled();
  await expect(page.getByRole("radio", { name: "Tulis cerita", exact: true })).toBeDisabled();
  await expect(assistant.getByRole("alert")).toContainText("Fitur scan struk belum diaktifkan");
  await expect(title).toBeEnabled();
  await expect(title).toHaveValue("Belanja yang sedang diisi");
  await expect(page.getByLabel("Harga satuan 1 (Rp)", { exact: true })).toHaveValue("60000");
  expect(await testDb.attachment.count({ where: { householdId: fixture.houseA.id } })).toBe(1);

  await assistant.getByRole("button", { name: "Ganti rincian dari struk", exact: true }).click();
  await expect(assistant.getByRole("alert")).toContainText("Foto sudah terlampir");
  await expect(title).toBeEnabled();
  expect(await testDb.attachment.count({ where: { householdId: fixture.houseA.id } })).toBe(1);
  await assistant.getByRole("button", { name: "Hapus foto", exact: true }).click();
  await expect(assistant.getByAltText("Pratinjau foto struk")).not.toBeVisible();
  await expect(page.getByText("Lampirkan bukti saja (opsional)", { exact: true })).toBeVisible();
  // Removing from the form preserves the uploaded record and audit history.
  expect(await testDb.attachment.count({ where: { householdId: fixture.houseA.id } })).toBe(1);
});

test("contoh cerita dapat diedit, tetap ada saat pindah mode, dan Enter membuat baris baru", async ({ page }, testInfo) => {
  await openTransaction(page);
  const assistant = page.getByRole("region", { name: "Cara mencatat pengeluaran" });
  await page.getByText("Tulis cerita", { exact: true }).click();
  const prompt = page.getByLabel("Ceritakan belanjamu", { exact: true });
  await expect(assistant.getByRole("button", { name: "Buat rincian", exact: true })).toBeDisabled();
  await assistant.getByRole("button", { name: "Belanja bersama", exact: true }).click();
  const example = await prompt.inputValue();
  expect(example).toContain("beras 60 ribu");
  await expect(prompt).toBeFocused();
  await prompt.press("Control+End");
  await prompt.press("Enter");
  await expect(prompt).toHaveValue(example + "\n");
  await expect(page.locator("form").getByRole("alert")).not.toBeVisible();

  await page.getByText("Foto struk", { exact: true }).click();
  await page.getByLabel("Pilih foto struk", { exact: true }).setInputFiles(photo);
  await page.getByText("Tulis cerita", { exact: true }).click();
  await expect(prompt).toHaveValue(example + "\n");
  await page.evaluate(() => window.scrollTo(0, 0));
  await assistant.screenshot({ path: testInfo.outputPath("entry-text.png") });
  await assistant.getByRole("button", { name: "Buat rincian", exact: true }).click();
  await expect(assistant.getByRole("alert")).toContainText("Asisten belum tersedia");
  await expect(prompt).toHaveValue(example + "\n");
  await expect(prompt).toBeEnabled();

  await page.getByText("Foto struk", { exact: true }).click();
  await expect(assistant.getByAltText("Pratinjau foto struk")).toBeVisible();
  await page.getByText("Isi manual", { exact: true }).click();
  await assistant.getByRole("button", { name: "Mulai isi rincian", exact: true }).click();
  await expect(page.getByLabel("Judul transaksi", { exact: true })).toBeFocused();
  await page.getByLabel("Judul transaksi", { exact: true }).fill("Belanja dari cerita");
  await page.getByLabel("Nama item 1", { exact: true }).fill("Beras");
  await page.getByLabel("Harga satuan 1 (Rp)", { exact: true }).fill("60000");
  await page.getByRole("button", { name: "Periksa pembagian dan saldo", exact: true }).click();
  await expect(page.getByRole("region", { name: "Pratinjau saldo" })).toContainText("30.000");
  await expect(page.getByRole("button", { name: "Simpan transaksi", exact: true })).toBeEnabled();
  const dimensions = await page.evaluate(() => ({ content: document.documentElement.scrollWidth, viewport: innerWidth }));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport);
});

test("foto tidak valid ditolak dan pilihan dapat diakses dengan keyboard", async ({ page }) => {
  const fixture = await openTransaction(page);
  const assistant = page.getByRole("region", { name: "Cara mencatat pengeluaran" });
  await expect(page.getByLabel("Ambil foto struk", { exact: true })).toHaveAttribute("capture", "environment");
  // Use the real button so a streamed form is hydrated before file selection.
  const fileChooser = page.waitForEvent("filechooser");
  await assistant.getByRole("button", { name: "Pilih foto", exact: true }).click();
  await (await fileChooser).setFiles({ name: "bukti.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7") });
  await expect(assistant.getByRole("alert")).toContainText("JPG, PNG, atau WEBP");
  await page.getByLabel("Pilih foto struk", { exact: true }).setInputFiles({ name: "besar.png", mimeType: "image/png", buffer: Buffer.alloc(2 * 1024 * 1024 + 1) });
  await expect(assistant.getByRole("alert")).toContainText("Foto melebihi 2 MB");
  await page.getByLabel("Pilih foto struk", { exact: true }).setInputFiles(photo);
  await expect(assistant.getByRole("alert")).not.toBeVisible();
  await assistant.getByRole("button", { name: "Hapus foto", exact: true }).click();
  await page.getByLabel("Pilih foto struk", { exact: true }).setInputFiles(photo);
  await expect(assistant.getByAltText("Pratinjau foto struk")).toBeVisible();
  expect(await testDb.attachment.count({ where: { householdId: fixture.houseA.id } })).toBe(0);

  await page.getByRole("radio", { name: "Foto struk", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: "Tulis cerita", exact: true })).toBeChecked();
  await expect(page.getByLabel("Ceritakan belanjamu", { exact: true })).toBeVisible();
});
