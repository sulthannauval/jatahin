import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../db/schema";
import type { DB } from "../db";
import { getBillReminders } from "../bill-queries";
import { writePayday } from "../payday-writes";

const TODAY = "2026-12-16";

/** Payday on the 10th, the salary already in, and two tagihan pas gajian waiting for December. */
async function seeded() {
  const client = new PGlite();
  await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
  const db = drizzle(client, { schema }) as unknown as DB;
  const [gaji, langganan] = await db
    .insert(schema.categories)
    .values([{ name: "Gaji", kind: "income", group: "Rutin" }, { name: "Langganan", kind: "expense", group: "Rutin" }])
    .returning();
  await db.insert(schema.settings).values({ id: 1, paydayDay: 10, salaryCategoryId: gaji.id });
  await db.insert(schema.transactions).values({ date: "2026-12-10", categoryId: gaji.id, description: "Gaji", amount: 5_000_000 });
  const [music, listrik] = await db
    .insert(schema.bills)
    .values([
      { name: "Appmus", categoryId: langganan.id, schedule: "payday", createdAt: new Date("2026-12-01T00:00:00Z") },
      { name: "Listrik PLN", categoryId: langganan.id, schedule: "payday", createdAt: new Date("2026-12-01T00:00:00Z") },
    ])
    .returning();
  return { db, music, listrik };
}

describe("payday sheet: Lewati", () => {
  it("settles a skipped tagihan with no transaction, and the banner goes once all are settled", async () => {
    const { db, music, listrik } = await seeded();
    expect((await getBillReminders(db, TODAY)).payday?.bills.map((b) => b.name)).toEqual(["Appmus", "Listrik PLN"]);

    const n = await writePayday(db, {
      month: "2026-12",
      date: TODAY,
      salary: null,
      paid: [{ bill: listrik, amount: 581_414 }],
      skipped: [music.id],
      saving: null,
    });
    expect(n).toBe(2);

    const rows = await db.select().from(schema.billPayments);
    expect(rows.find((r) => r.billId === music.id)?.transactionId).toBeNull();
    expect(rows.find((r) => r.billId === listrik.id)?.transactionId).not.toBeNull();
    const spent = await db.select().from(schema.transactions);
    expect(spent.map((t) => t.description).sort()).toEqual(["Gaji", "Listrik PLN"]);

    expect((await getBillReminders(db, TODAY)).payday).toBeNull();
  });

  it("skips the only tagihan on its own, and leaves one settled meanwhile alone", async () => {
    const { db, music, listrik } = await seeded();
    await db.insert(schema.billPayments).values({ billId: listrik.id, month: "2026-12-01", transactionId: null });

    const n = await writePayday(db, { month: "2026-12", date: TODAY, salary: null, paid: [], skipped: [music.id, listrik.id], saving: null });
    expect(n).toBe(1);
    expect(await db.select().from(schema.billPayments)).toHaveLength(2);
    expect((await getBillReminders(db, TODAY)).payday).toBeNull();
  });
});
