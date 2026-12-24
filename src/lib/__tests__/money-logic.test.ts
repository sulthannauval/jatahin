import { describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import * as schema from "../db/schema";
import type { DB } from "../db";
import { billPayments, bills, budgets, categories, potAdjustments, pots, transactions, transfers } from "../db/schema";
import { loadBills } from "../bill-queries";
import { expenseTx, insertTransaction, linkPayment, unlinkPayment, updateTransaction } from "../bill-writes";
import { writePayday } from "../payday-writes";
import { hasFinanceData, restoreBackup, readBackup } from "../backup/db";
import { applyImport } from "../import/apply";
import { parseWorkbook, type Sheet } from "../import/parse";
import { getDashboard } from "../queries";
import { reconcilePotRow, setPotArchivedRow } from "../pot-writes";
import { paydayInputSchema } from "../validate";

vi.mock("server-only", () => ({}));

async function freshDb(): Promise<DB> {
  const client = new PGlite();
  await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
  return drizzle(client, { schema }) as unknown as DB;
}

async function seeded() {
  const db = await freshDb();
  await db.insert(categories).values([
    { id: 1, name: "Gaji", kind: "income", group: "Rutin" },
    { id: 2, name: "Utility", kind: "expense", group: "Kebutuhan" },
  ]);
  await db.insert(pots).values({ id: 1, name: "Dana Darurat", kind: "saving" });
  await db.insert(schema.settings).values({ id: 1, paydayDay: 10, salaryCategoryId: 1 });
  await db.insert(bills).values({ id: 1, name: "Listrik PLN", categoryId: 2, schedule: "payday", amount: 500_000, createdAt: new Date("2026-11-01T00:00:00Z") });
  return db;
}

describe("payday sheet sent twice", () => {
  it("saves the salary, the tagihan and the move to savings once", async () => {
    const db = await seeded();
    const [bill] = await db.select().from(bills);
    const w = {
      month: "2026-12", date: "2026-12-10",
      salary: { categoryId: 1, amount: 5_000_000 },
      paid: [{ bill, amount: 510_000 }], skipped: [],
      saving: { potId: 1, amount: 1_000_000, after: 0 },
    };
    expect(await writePayday(db, w)).toBe(3);
    expect(await writePayday(db, w)).toBe(0);
    expect(await db.select().from(transactions)).toHaveLength(2);
    expect(await db.select().from(transfers)).toHaveLength(1);
    // Opened again later, the sheet has seen that move: the same amount once more is a second move, not a repeat.
    const [first] = await db.select().from(transfers);
    const second = { ...w, salary: null, paid: [], saving: { ...w.saving, after: first.id } };
    expect(await writePayday(db, second)).toBe(1);
    expect(await writePayday(db, second)).toBe(0);
    expect(await db.select().from(transfers)).toHaveLength(2);
    // Next month's sheet still saves.
    const [b2] = await db.select().from(bills);
    expect(await writePayday(db, { ...w, month: "2027-01", date: "2027-01-10", paid: [{ bill: b2, amount: 1 }] })).toBe(3);
  });
});

describe("tagihan created early in the morning (WIB)", () => {
  it("counts from its Jakarta date, not the UTC one", async () => {
    const db = await seeded();
    // 05:00 WIB on 2 December is still 1 December in UTC.
    await db.update(bills).set({ createdAt: new Date("2026-12-01T22:00:00Z") });
    expect((await loadBills(db)).bills[0].createdOn).toBe("2026-12-02");
  });
});

describe("refusing to import over existing data", () => {
  it("counts any finance table, not only transactions", async () => {
    const db = await freshDb();
    expect(await hasFinanceData(db)).toBe(false);
    await db.insert(categories).values({ id: 2, name: "Utility", kind: "expense", group: "Kebutuhan" });
    expect(await hasFinanceData(db)).toBe(false);
    await db.insert(budgets).values({ month: "2026-12-01", categoryId: 2, amount: 100 });
    expect(await hasFinanceData(db)).toBe(true);
    const backup = await readBackup(db);
    await expect(restoreBackup(db, backup, false)).rejects.toThrow(/sudah berisi data/);
    const data = { categories: [], pots: [], transactions: [], budgets: [], settings: { carryStartMonth: null, carryStartBalance: 0 }, warnings: [] };
    await expect(applyImport(db, data, false)).rejects.toThrow(/sudah berisi data/);
  });

  it("sees a kantong on its own", async () => {
    const db = await freshDb();
    await db.insert(pots).values({ name: "Liburan" });
    expect(await hasFinanceData(db)).toBe(true);
  });
});

describe("hiding a saving kantong", () => {
  it("keeps what past months saved", async () => {
    const db = await seeded();
    await db.delete(bills);
    await db.insert(transfers).values({ date: "2026-11-12", fromPotId: null, toPotId: 1, amount: 700_000 });
    const before = (await getDashboard(db, "2026-11", "2026-12-20")).saved;
    expect(before).toBe(700_000);
    expect(await setPotArchivedRow(db, 1, true)).toBeNull();
    expect((await getDashboard(db, "2026-11", "2026-12-20")).saved).toBe(700_000);
  });

  it("is refused while a tagihan is paid from it", async () => {
    const db = await seeded();
    await db.update(bills).set({ potId: 1 });
    expect(await setPotArchivedRow(db, 1, true)).toMatch(/dipakai tagihan Listrik PLN/);
    expect((await db.select().from(pots))[0].archived).toBe(false);
    expect(await setPotArchivedRow(db, 99, true)).toBe("Kantong tidak ditemukan.");
  });
});

describe("the next amount and Bukan ini", () => {
  it("comes back when an automatic match is undone", async () => {
    const db = await seeded();
    const { id, paid } = await insertTransaction(db, { date: "2026-12-10", categoryId: 2, potId: null, description: "Listrik PLN", amount: 500_000 }, "expense", null);
    expect(paid?.auto).toBe(true);
    expect((await db.select().from(bills))[0].amount).toBeNull();
    await unlinkPayment(db, 1, paid!.month);
    expect((await db.select().from(bills))[0].amount).toBe(500_000);
    expect(await db.select().from(transactions).where(eq(transactions.id, id))).toHaveLength(1);
  });

  it("is not brought back over a later payment", async () => {
    const db = await seeded();
    await db.insert(transactions).values([
      { id: 1, date: "2026-11-10", categoryId: 2, description: "PLN", amount: 480_000 },
      { id: 2, date: "2026-12-10", categoryId: 2, description: "PLN", amount: 490_000 },
    ]);
    await linkPayment(db, 1, "2026-11", 1);
    await linkPayment(db, 1, "2026-12", 2);
    await unlinkPayment(db, 1, "2026-11");
    expect((await db.select().from(bills))[0].amount).toBeNull();
  });

  it("opens the month when the payment is changed to income", async () => {
    const db = await seeded();
    const v = { date: "2026-12-10", categoryId: 2, potId: null, description: "Listrik PLN", amount: 500_000 };
    const { id } = await insertTransaction(db, v, "expense", null);
    expect(await db.select().from(billPayments)).toHaveLength(1);
    expect(await updateTransaction(db, id, { ...v, categoryId: 1 }, "income")).toBe(true);
    expect(await db.select().from(billPayments)).toHaveLength(0);
    expect((await db.select().from(bills))[0].amount).toBe(500_000);
  });

  it("only pays with spending that exists", async () => {
    const db = await seeded();
    await db.insert(transactions).values([
      { id: 1, date: "2026-12-10", categoryId: 1, description: "Gaji", amount: 1 },
      { id: 2, date: "2026-12-10", categoryId: 2, description: "PLN", amount: 1 },
    ]);
    expect(await expenseTx(db, 1)).toBeNull();
    expect(await expenseTx(db, 99)).toBeNull();
    expect(await expenseTx(db, 2)).toEqual({ date: "2026-12-10" });
  });
});

describe("matching a kantong with the bank", () => {
  it("saves the difference once when sent twice, and leaves out entries dated later", async () => {
    const db = await seeded();
    await db.insert(transfers).values([
      { date: "2026-12-01", fromPotId: null, toPotId: 1, amount: 1_000_000 },
      // Recorded ahead: not in the bank yet.
      { date: "2026-12-30", fromPotId: null, toPotId: 1, amount: 300_000 },
    ]);
    const [a, b] = await Promise.all([
      reconcilePotRow(db, 1, 1_000_500, "Selisih bank", "2026-12-24"),
      reconcilePotRow(db, 1, 1_000_500, "Selisih bank", "2026-12-24"),
    ]);
    expect([a!.diff, b!.diff].sort()).toEqual([0, 500]);
    const adj = await db.select().from(potAdjustments);
    expect(adj).toEqual([expect.objectContaining({ amount: 500, date: "2026-12-24" })]);
    expect(await reconcilePotRow(db, 99, 1, "x", "2026-12-24")).toBeNull();
  });
});

describe("payday sheet input", () => {
  const ok = { month: "2026-12", date: "2026-12-10", salary: null, bills: [{ billId: 1, amount: "10.000" }], saving: null };
  it("accepts a well formed sheet, with the date in a month next to it", () => {
    expect(paydayInputSchema.safeParse(ok).success).toBe(true);
    expect(paydayInputSchema.safeParse({ ...ok, saving: { potId: 1, amount: "1", after: 0 } }).success).toBe(true);
    expect(paydayInputSchema.safeParse({ ...ok, date: "2026-11-29" }).success).toBe(true);
  });
  it("refuses bad months, far dates and bad ids", () => {
    expect(paydayInputSchema.safeParse({ ...ok, month: "2026-13" }).success).toBe(false);
    expect(paydayInputSchema.safeParse({ ...ok, date: "2027-03-01" }).success).toBe(false);
    expect(paydayInputSchema.safeParse({ ...ok, bills: [{ billId: -1, amount: "1" }] }).success).toBe(false);
    expect(paydayInputSchema.safeParse({ ...ok, saving: { potId: 1.5, amount: "1", after: 0 } }).success).toBe(false);
    expect(paydayInputSchema.safeParse({ ...ok, bills: "x" }).success).toBe(false);
  });
});

describe("spreadsheet import", () => {
  const book = (log: unknown[][], goals: unknown[][] = []): Sheet[] => [
    { sheet: "Categories", data: [[null, "Kategori"], [null, "Makan", "Kebutuhan"], [null, null, null, null, "Gaji", "Rutin"]] as never },
    { sheet: "Saving Goals", data: [[null, "Nama Goal"], ...goals] as never },
    { sheet: "Daily Log", data: [[null, "Tanggal"], ...log] as never },
  ];
  it("drops the time of an Excel serial date and rounds a goal target", () => {
    // 46015.75 is 24 Dec 2025 at 18:00.
    const d = parseWorkbook(book([[null, 46015.75, null, "Makan", "nasi", null, 25_000]], [[null, "Liburan", 1_500_000.6]]));
    expect(d.transactions[0].date).toBe("2025-12-24");
    expect(d.pots.find((p) => p.name === "Liburan")?.target).toBe(1_500_001);
  });
  it("reports an amount that rounds to 0 with its row", () => {
    expect(() => parseWorkbook(book([[null, 46014, null, "Makan", "x", null, 0.3]]))).toThrow(/Baris 2/);
  });
});
