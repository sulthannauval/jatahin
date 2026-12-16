import { and, eq, inArray } from "drizzle-orm";
import type { DB } from "./db";
import { billPayments, bills, transactions, transfers } from "./db/schema";
import { monthName, monthStart } from "./dates";

export type PaydayWrite = {
  month: string;
  date: string;
  salary: { categoryId: number; amount: number } | null;
  /** Tagihan paid now: each becomes an expense linked to the month. */
  paid: { bill: { id: number; name: string; categoryId: number; potId: number | null }; amount: number }[];
  /** Tagihan not paid this month: the month is settled with no transaction, like "Lewati" on the Tagihan page. */
  skipped: number[];
  saving: { potId: number; amount: number } | null;
};

/** Writes the payday sheet in one transaction. Returns how many entries it saved. */
export async function writePayday(db: DB, w: PaydayWrite): Promise<number> {
  const month = monthStart(w.month);
  const ids = [...w.paid.map((p) => p.bill.id), ...w.skipped];
  return db.transaction(async (tx) => {
    // A tagihan settled in the meantime (another tab, a reminder) is left as it is.
    const done = new Set(
      (await tx.select({ billId: billPayments.billId }).from(billPayments).where(and(eq(billPayments.month, month), inArray(billPayments.billId, ids.concat(-1))))).map((r) => r.billId),
    );
    let n = 0;
    if (w.salary) {
      await tx.insert(transactions).values({ date: w.date, categoryId: w.salary.categoryId, potId: null, description: "Gaji", amount: w.salary.amount });
      n++;
    }
    for (const { bill: b, amount } of w.paid) {
      if (done.has(b.id)) continue;
      const [row] = await tx.insert(transactions).values({ date: w.date, categoryId: b.categoryId, potId: b.potId, description: b.name, amount }).returning({ id: transactions.id });
      await tx.insert(billPayments).values({ billId: b.id, month, transactionId: row.id });
      await tx.update(bills).set({ amount: null }).where(eq(bills.id, b.id));
      n++;
    }
    for (const id of w.skipped) {
      if (done.has(id)) continue;
      await tx.insert(billPayments).values({ billId: id, month, transactionId: null });
      n++;
    }
    if (w.saving) {
      await tx.insert(transfers).values({ date: w.date, fromPotId: null, toPotId: w.saving.potId, amount: w.saving.amount, note: `Gajian ${monthName(w.month)}` });
      n++;
    }
    return n;
  });
}
