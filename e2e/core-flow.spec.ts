import { expect, test, type Page } from "@playwright/test";
import { E2E } from "./env";

// Indonesian grouping, as the app writes rupiah: 4955000 -> "Rp4.955.000".
const rp = (n: number) => "Rp" + new Intl.NumberFormat("id-ID").format(n);

const balance = (page: Page) => page.getByRole("region", { name: "Saldo Kantong Utama" });

test("log in, record an expense, find it in Transaksi and see the balance drop", async ({ page }) => {
  const expense = 45_000;
  const note = "Nasi padang dan es teh";

  // Signed out, the app sends every page to the login form.
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel("Email").fill(E2E.email);
  await page.getByLabel("Password").fill(E2E.password);
  await page.getByRole("button", { name: "Masuk" }).click();

  // Beranda: the seeded salary is the whole balance.
  await expect(page).toHaveURL(/:\d+\/$/);
  await expect(balance(page)).toContainText(rp(E2E.salary));

  // Catat transaksi: an expense in Makan with a note.
  await page.getByRole("button", { name: "Catat transaksi" }).first().click();
  const sheet = page.getByRole("dialog", { name: "Catat transaksi" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("radio", { name: "Pengeluaran" })).toHaveAttribute("aria-checked", "true");
  await sheet.getByLabel("Nominal").fill(String(expense));
  await sheet.getByRole("button", { name: /^Kategori/ }).click();
  // A category can sit under "Sering digunakan" and under its group, so every option needs a unique id.
  const optionIds = await sheet
    .getByRole("listbox", { name: "Kategori" })
    .getByRole("option")
    .evaluateAll((els) => els.map((el) => el.id));
  expect(optionIds.length).toBeGreaterThan(1);
  expect(optionIds.every(Boolean)).toBe(true);
  expect(new Set(optionIds).size).toBe(optionIds.length);
  const activeId = await sheet.getByPlaceholder("Cari kategori…").getAttribute("aria-activedescendant");
  expect(activeId).toBeTruthy();
  await expect(sheet.locator(`[id="${activeId}"]`)).toHaveCount(1);
  await sheet.getByRole("group", { name: "Kebutuhan" }).getByRole("option", { name: "Makan" }).click();
  await expect(sheet.getByRole("button", { name: /^Kategori/ })).toContainText("Makan");
  await sheet.locator("#tx-desc").fill(note);
  await sheet.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(sheet).toBeHidden();

  // Transaksi lists it with its amount.
  await page.goto("/transaksi");
  const row = page.getByRole("listitem").filter({ hasText: note });
  await expect(row).toBeVisible();
  await expect(row).toContainText(rp(expense));

  // Beranda: the balance is the salary less the expense.
  await page.goto("/");
  await expect(balance(page)).toContainText(rp(E2E.salary - expense));
});
