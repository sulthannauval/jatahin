import "server-only";
import { getDb } from "../db";
import { LOCK_MINUTES, attemptSucceeded, beginAttempt } from "./account";
import { clientIp } from "./dal";
import { verifyPassword } from "./password";

/**
 * Checks the current password before a sensitive change, counting wrong guesses toward the sign-in lockout.
 * Callers hold a valid session, so only this IP's limit applies: a flood of failed sign-ins from elsewhere
 * must not stop the owner from changing their password.
 */
export async function confirmPassword(hash: string, password: string): Promise<string | null> {
  const db = await getDb();
  const attempt = await beginAttempt(db, await clientIp(), { global: false });
  if (attempt.locked) return `Terlalu banyak percobaan gagal. Coba lagi ${LOCK_MINUTES} menit lagi.`;
  if (!(await verifyPassword(password, hash))) return "Password saat ini salah.";
  await attemptSucceeded(db, attempt);
  return null;
}
