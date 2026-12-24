// The single account's data access. No Next.js imports, so it runs in server actions, scripts and tests alike.
import { and, eq, gte, lt, sql } from "drizzle-orm";
import type { DB } from "../db";
import { account, loginAttempts } from "../db/schema";
import { cancelTokens } from "./tokens";

export type Account = typeof account.$inferSelect;

export async function getAccount(db: DB): Promise<Account | null> {
  const [row] = await db.select().from(account).where(eq(account.id, 1));
  return row ?? null;
}

/** Creates the one account. False when it already exists. */
export async function createAccount(db: DB, email: string, passwordHash: string): Promise<boolean> {
  const rows = await db.insert(account).values({ id: 1, email: email.trim().toLowerCase(), passwordHash }).onConflictDoNothing().returning({ id: account.id });
  return rows.length > 0;
}

export async function recordLogin(db: DB, ip: string): Promise<void> {
  await db.update(account).set({ lastLoginAt: sql`now()`, lastLoginIp: ip }).where(eq(account.id, 1));
}

/** Pending email links would outlive a credential change, so every change of session version cancels them. */
async function cancelPendingLinks(db: DB): Promise<void> {
  await Promise.all([cancelTokens(db, "email_change"), cancelTokens(db, "reset")]);
}

/** Store a new password hash, end every existing session and cancel pending email links. Returns the new session version. */
export async function setPasswordHash(db: DB, passwordHash: string): Promise<number> {
  const [row] = await db
    .update(account)
    .set({ passwordHash, passwordChangedAt: sql`now()`, sessionVersion: sql`${account.sessionVersion} + 1` })
    .where(eq(account.id, 1))
    .returning({ v: account.sessionVersion });
  if (!row) throw new Error("Akun belum dibuat.");
  await cancelPendingLinks(db);
  return row.v;
}

export async function setEmail(db: DB, email: string): Promise<void> {
  await db.update(account).set({ email: email.trim().toLowerCase() }).where(eq(account.id, 1));
}

/** End every session, including the current one, and cancel pending email links. Returns the new session version. */
export async function bumpSessionVersion(db: DB): Promise<number> {
  const [row] = await db
    .update(account)
    .set({ sessionVersion: sql`${account.sessionVersion} + 1` })
    .where(eq(account.id, 1))
    .returning({ v: account.sessionVersion });
  if (!row) throw new Error("Akun belum dibuat.");
  await cancelPendingLinks(db);
  return row.v;
}

// ── Failed attempts (sign-in and password checks share one limit) ──

export const LOCK_MINUTES = 15;
const MAX_PER_IP = 5;
const MAX_GLOBAL = 30;

export type Attempt = { id: number; locked: boolean };

/**
 * Call before checking a password. The attempt is stored first and counted after, so parallel guesses all see
 * each other and can't slip past the limit together. Its row stays as a failure unless `attemptSucceeded` runs.
 *
 * An IP is locked after 5 failures. The global cap (30 failures from anywhere) only blocks IPs that have already
 * failed once, so a spray of guesses from many addresses throttles them without locking the owner out.
 * `global: false` skips it entirely (password checks from a signed-in session).
 */
export async function beginAttempt(db: DB, ip: string, opts: { global?: boolean } = {}): Promise<Attempt> {
  const [row] = await db.insert(loginAttempts).values({ ip }).returning({ id: loginAttempts.id });
  const since = sql`now() - make_interval(mins => ${LOCK_MINUTES})`;
  const [[mine], [all]] = await Promise.all([
    db.select({ n: sql<number>`count(*)::int` }).from(loginAttempts).where(and(eq(loginAttempts.ip, ip), gte(loginAttempts.createdAt, since))),
    db.select({ n: sql<number>`count(*)::int` }).from(loginAttempts).where(gte(loginAttempts.createdAt, since)),
  ]);
  // Both counts include this attempt.
  const locked = mine.n > MAX_PER_IP || (opts.global !== false && mine.n > 1 && all.n > MAX_GLOBAL);
  // A refused attempt never reached the password check, so it doesn't stretch the lockout.
  if (locked) await db.delete(loginAttempts).where(eq(loginAttempts.id, row.id));
  await db.delete(loginAttempts).where(lt(loginAttempts.createdAt, sql`now() - interval '1 day'`));
  return { id: row.id, locked };
}

/** The password was right: this attempt is not a failure. */
export async function attemptSucceeded(db: DB, attempt: Attempt): Promise<void> {
  await db.delete(loginAttempts).where(eq(loginAttempts.id, attempt.id));
}

/** Clears failures for one IP, or all of them (after a password reset). */
export async function clearFailures(db: DB, ip?: string): Promise<void> {
  await db.delete(loginAttempts).where(ip ? eq(loginAttempts.ip, ip) : sql`true`);
}

export async function failuresLastDay(db: DB): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(loginAttempts)
    .where(gte(loginAttempts.createdAt, sql`now() - interval '1 day'`));
  return row.n;
}
