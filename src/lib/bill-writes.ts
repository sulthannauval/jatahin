import "server-only";
import { and, eq, gt, isNotNull, isNull } from "drizzle-orm";
import type { DB, Exec } from "./db";
import { billPayments, bills, categories, transactions } from "./db/schema";
import { isMonthKey, monthOf, monthStart } from "./dates";
import { matchPayment, type MatchTx } from "./bills";
import { matchCandidates } from "./bill-queries";

/**
 * Marks a tagihan month as paid by a transaction. False when that month is already settled or the tx is in use.
 * A payment uses up the amount set for the next one, so the one after follows this payment again. The amount used up
 * is kept on the payment, so undoing it puts the amount back.
 */
export async function linkPayment(db: Exec, billId: number, month: string, transactionId: number | null): Promise<boolean> {
  if (!isMonthKey(month)) return false;
  return db.transaction(async (tx) => {
    const [b] = transactionId === null ? [] : await tx.select({ amount: bills.amount }).from(bills).where(eq(bills.id, billId));
    const rows = await tx
      .insert(billPayments)
      .values({ billId, month: monthStart(month), transactionId, clearedAmount: b?.amount ?? null })
      .onConflictDoNothing()
      .returning({ billId: billPayments.billId });
    if (rows.length && transactionId !== null) await tx.update(bills).set({ amount: null }).where(eq(bills.id, billId));
    return rows.length > 0;
  });
}

/**
 * Opens a settled month again. The next amount the payment used up comes back, unless a newer amount was typed in
 * meanwhile or a later month was paid since (that payment is the one the next one follows).
 */
export async function unlinkPayment(db: Exec, billId: number, month: string) {
  if (!isMonthKey(month)) return;
  const start = monthStart(month);
  await db.transaction(async (tx) => {
    const [gone] = await tx
      .delete(billPayments)
      .where(and(eq(billPayments.billId, billId), eq(billPayments.month, start)))
      .returning({ cleared: billPayments.clearedAmount });
    if (!gone || gone.cleared === null) return;
    const [later] = await tx
      .select({ month: billPayments.month })
      .from(billPayments)
      .where(and(eq(billPayments.billId, billId), gt(billPayments.month, start), isNotNull(billPayments.transactionId)))
      .limit(1);
    if (later) return;
    await tx.update(bills).set({ amount: gone.cleared }).where(and(eq(bills.id, billId), isNull(bills.amount)));
  });
}

/** Opens the tagihan month a transaction paid, if any (it stopped being a payment). */
export async function unlinkTransaction(db: Exec, transactionId: number) {
  const [p] = await db.select({ billId: billPayments.billId, month: billPayments.month }).from(billPayments).where(eq(billPayments.transactionId, transactionId));
  if (p) await unlinkPayment(db, p.billId, monthOf(p.month));
}

/** A transaction that can pay a tagihan: it exists and is spending. Null otherwise. */
export async function expenseTx(db: Exec, id: number): Promise<{ date: string } | null> {
  const [t] = await db
    .select({ date: transactions.date, kind: categories.kind })
    .from(transactions)
    .innerJoin(categories, eq(categories.id, transactions.categoryId))
    .where(eq(transactions.id, id));
  return t && t.kind === "expense" ? { date: t.date } : null;
}

/**
 * After a new expense is saved: the tagihan it pays. Either the one it was recorded for (from a reminder), or the one
 * it clearly matches. Returns what was marked, so the toast can offer "Bukan ini".
 */
export async function settleNewExpense(
  db: Exec,
  tx: MatchTx & { id: number },
  explicit: { billId: number; month: string } | null,
): Promise<{ billId: number; month: string; name: string; auto: boolean } | null> {
  if (explicit) {
    const [b] = await db.select({ name: bills.name }).from(bills).where(eq(bills.id, explicit.billId));
    if (b && (await linkPayment(db, explicit.billId, explicit.month, tx.id))) return { ...explicit, name: b.name, auto: false };
    return null;
  }
  const hit = matchPayment(tx, await matchCandidates(db, tx.date));
  if (hit && (await linkPayment(db, hit.billId, hit.month, tx.id))) return { billId: hit.billId, month: hit.month, name: hit.name, auto: true };
  return null;
}

type TxValues = { date: string; categoryId: number; potId: number | null; description: string; amount: number };

/** Saves a new transaction and, for spending, the tagihan it pays, in one database transaction. */
export async function insertTransaction(db: DB, values: TxValues, kind: "income" | "expense", explicit: { billId: number; month: string } | null) {
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(transactions).values(values).returning({ id: transactions.id });
    const paid = kind === "expense" ? await settleNewExpense(tx, { id: row.id, ...values }, explicit) : null;
    return { id: row.id, paid };
  });
}

/** Changes a transaction. One changed to income no longer pays a tagihan, so that month opens again. False if gone. */
export async function updateTransaction(db: DB, id: number, values: TxValues, kind: "income" | "expense"): Promise<boolean> {
  return db.transaction(async (tx) => {
    const res = await tx.update(transactions).set(values).where(eq(transactions.id, id)).returning({ id: transactions.id });
    if (!res.length) return false;
    if (kind === "income") await unlinkTransaction(tx, id);
    return true;
  });
}

/** Deletes a transaction; a tagihan month it paid opens again with its next amount back. */
export async function deleteTransactionRow(db: DB, id: number) {
  await db.transaction(async (tx) => {
    await unlinkTransaction(tx, id);
    await tx.delete(transactions).where(eq(transactions.id, id));
  });
}
