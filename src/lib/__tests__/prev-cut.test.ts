import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../db/schema";
import type { DB } from "../db";
import { getPrevCut } from "../queries";

async function seeded(): Promise<DB> {
  const client = new PGlite();
  await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
  const db = drizzle(client, { schema }) as unknown as DB;
  const [gaji, makan] = await db
    .insert(schema.categories)
    .values([{ name: "Gaji", kind: "income", group: "Rutin" }, { name: "Makan", kind: "expense", group: "Kebutuhan" }])
    .returning();
  await db.insert(schema.transactions).values([
    { date: "2026-11-02", categoryId: makan.id, amount: 50_000 },
    { date: "2026-11-05", categoryId: makan.id, amount: 30_000 },
    { date: "2026-11-06", categoryId: makan.id, amount: 70_000 },
    { date: "2026-11-25", categoryId: gaji.id, amount: 9_000_000 },
  ]);
  return db;
}

describe("getPrevCut", () => {
  it("cuts last month to the days so far while this month runs", async () => {
    const r = await getPrevCut(await seeded(), "2026-12", "2026-12-05");
    expect(r.running).toBe(true);
    expect(r.prev).toEqual({ from: "2026-11-01", to: "2026-11-05" });
    // A salary on the 25th is not set against the first five days of December.
    expect(r.prevCut.income).toBe(0);
    expect(r.prevCut.expense).toBe(80_000);
  });

  it("takes the whole of last month once this month is over", async () => {
    const r = await getPrevCut(await seeded(), "2026-12", "2027-01-03");
    expect(r.running).toBe(false);
    expect(r.prevCut.income).toBe(9_000_000);
    expect(r.prevCut.expense).toBe(150_000);
  });
});
