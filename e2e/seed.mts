// Builds the throwaway database the end-to-end test runs against: a fresh PGlite directory, migrated, with the
// owner account, two categories and this month's salary. It only ever opens the PGlite directory given in
// E2E_PGLITE_DIR, never DATABASE_URL, so a .env.local that points at a real database is never touched.
import { mkdirSync, rmSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { hashPassword } from "../src/lib/auth/password";
import { today } from "../src/lib/dates";
import { account, categories, transactions } from "../src/lib/db/schema";
import { E2E } from "./env";

rmSync(E2E.pgliteDir, { recursive: true, force: true });
mkdirSync(E2E.pgliteDir, { recursive: true });
const client = new PGlite(E2E.pgliteDir);
const db = drizzle(client);
await migrate(db, { migrationsFolder: "./drizzle" });

await db.insert(account).values({ email: E2E.email, passwordHash: await hashPassword(E2E.password) });
const [salary] = await db.insert(categories).values({ name: "Gaji", kind: "income", group: "Rutin" }).returning();
await db.insert(categories).values({ name: "Makan", kind: "expense", group: "Kebutuhan" });
await db.insert(transactions).values({ date: today(), categoryId: salary.id, description: "Gaji bulanan", amount: E2E.salary });

await client.close();
console.log(`✓ e2e database ready in ${E2E.pgliteDir}`);
