import { and, eq, gt, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import type { DB } from "./db";
import { billPayments, bills, settings, transactions, transfers } from "./db/schema";
import { addMonths, monthName, monthOf, monthStart } from "./dates";
import { periodFor } from "./bills";

export type PaydayWrite = {
  month: string;
  date: string;
  salary: { categoryId: number; amount: number } | null;
  /** Tagihan paid now: each becomes an expense linked to the month. */
  paid: { bill: { id: number; name: string; categoryId: number; potId: number | null }; amount: number }[];
  /** Tagihan not paid this month: the month is settled with no transaction, like "Lewati" on the Tagihan page. */
  skipped: number[];
  /** `after`: the newest move between kantong when the sheet was opened, to tell a repeat from a second move. */
  saving: { potId: number; amount: number; after: number } | null;
};

/** Advisory lock namespace for the payday sheet (any fixed number; only this code takes it). */
const PAYDAY_LOCK = 4202;

/**
 * Writes the payday sheet in one transaction. Returns how many entries it saved.
 * Sending it again (a double tap, a retry) saves nothing twice:
 * - the salary is left out when this payday already has one in that category (the same rule the sheet uses to show
 *   "sudah dicatat": the nearest payday to its date is this one);
 * - a tagihan settled meanwhile is left as it is;
 * - the move to savings is left out when this payday's sheet already saved one since it was opened. A sheet opened
 *   later (the rest of the plan, moved another day) has seen that one, so its own move is saved.
 */
export async function writePayday(db: DB, w: PaydayWrite): Promise<number> {
  const month = monthStart(w.month);
  const ids = [...w.paid.map((p) => p.bill.id), ...w.skipped];
  const note = `Gajian ${monthName(w.month)}`;
  return db.transaction(async (tx) => {
    // One payday sheet at a time, so two sends cannot both find nothing saved yet.
    await tx.execute(sql`select pg_advisory_xact_lock(${PAYDAY_LOCK}, 0)`);
    // A tagihan settled in the meantime (another tab, a reminder) is left as it is.
    const done = new Set(
      (await tx.select({ billId: billPayments.billId }).from(billPayments).where(and(eq(billPayments.month, month), inArray(billPayments.billId, ids.concat(-1))))).map((r) => r.billId),
    );
    // Around the month: an early or late salary can fall in the month before or after.
    const from = monthStart(addMonths(w.month, -1));
    const to = monthStart(addMonths(w.month, 2));
    let n = 0;
    if (w.salary) {
      const [cfg] = await tx.select({ paydayDay: settings.paydayDay }).from(settings).where(eq(settings.id, 1));
      const belongs = (date: string) => (cfg?.paydayDay ? periodFor(date, cfg.paydayDay) : monthOf(date)) === w.month;
      const salaries = await tx
        .select({ date: transactions.date })
        .from(transactions)
        .where(and(eq(transactions.categoryId, w.salary.categoryId), gte(transactions.date, from), lt(transactions.date, to)));
      if (!salaries.some((s) => belongs(s.date))) {
        await tx.insert(transactions).values({ date: w.date, categoryId: w.salary.categoryId, potId: null, description: "Gaji", amount: w.salary.amount });
        n++;
      }
    }
    for (const { bill: b, amount } of w.paid) {
      if (done.has(b.id)) continue;
      const [row] = await tx.insert(transactions).values({ date: w.date, categoryId: b.categoryId, potId: b.potId, description: b.name, amount }).returning({ id: transactions.id });
      const [cur] = await tx.select({ amount: bills.amount }).from(bills).where(eq(bills.id, b.id));
      await tx.insert(billPayments).values({ billId: b.id, month, transactionId: row.id, clearedAmount: cur?.amount ?? null });
      await tx.update(bills).set({ amount: null }).where(eq(bills.id, b.id));
      n++;
    }
    for (const id of w.skipped) {
      if (done.has(id)) continue;
      await tx.insert(billPayments).values({ billId: id, month, transactionId: null });
      n++;
    }
    if (w.saving) {
      const [moved] = await tx
        .select({ id: transfers.id })
        .from(transfers)
        .where(and(isNull(transfers.fromPotId), eq(transfers.note, note), gt(transfers.id, w.saving.after)))
        .limit(1);
      if (!moved) {
        await tx.insert(transfers).values({ date: w.date, fromPotId: null, toPotId: w.saving.potId, amount: w.saving.amount, note });
        n++;
      }
    }
    return n;
  });
}
