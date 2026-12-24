import { eq, sql } from "drizzle-orm";
import type { DB } from "./db";
import { bills, potAdjustments, pots } from "./db/schema";
import { potBalanceAsOf } from "./queries";

/** Advisory lock namespace for reconcile (any fixed number; only this code takes it). */
const RECONCILE_LOCK = 4201;

/** Hides or shows a kantong. Refuses to hide one a tagihan is paid from. Returns the error, or null when done. */
export async function setPotArchivedRow(db: DB, id: number, archived: boolean): Promise<string | null> {
  return db.transaction(async (tx) => {
    const [pot] = await tx.select({ id: pots.id }).from(pots).where(eq(pots.id, id));
    if (!pot) return "Kantong tidak ditemukan.";
    if (archived) {
      const used = await tx.select({ name: bills.name }).from(bills).where(eq(bills.potId, id)).limit(1);
      if (used.length) return `Kantong ini dipakai tagihan ${used[0].name}. Ganti kantong tagihannya dulu.`;
    }
    await tx.update(pots).set({ archived }).where(eq(pots.id, id));
    return null;
  });
}

/**
 * Matches a kantong against the bank balance of `date`: the difference is saved as an adjustment dated `date`. The
 * balance compared is the one at the end of that day, so entries recorded ahead for later dates are left out (they
 * are not in the bank yet). Reading the balance and saving the adjustment happen in one locked database transaction,
 * so sending the same bank balance twice saves the difference once: the second time it is 0.
 * Null when the kantong does not exist.
 */
export async function reconcilePotRow(db: DB, potId: number, bank: number, note: string, date: string) {
  return db.transaction(async (tx) => {
    // One reconcile at a time, so two sends cannot both read the balance before either saves.
    await tx.execute(sql`select pg_advisory_xact_lock(${RECONCILE_LOCK}, ${potId})`);
    const now = await potBalanceAsOf(tx, potId, date);
    if (!now) return null;
    const diff = bank - now.balance;
    if (diff !== 0) await tx.insert(potAdjustments).values({ potId, date, amount: diff, note });
    return { name: now.pot.name, diff };
  });
}
