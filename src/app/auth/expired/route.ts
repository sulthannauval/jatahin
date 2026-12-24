import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { getAccount } from "@/lib/auth/account";
import { SESSION_COOKIE, clearedSessionCookie, readSessionToken } from "@/lib/auth/session";

// Where requireSession() sends a session that was ended elsewhere: drop the cookie, then sign in again.
// A plain GET, so any site can link here: a cookie that still matches the account is kept, or a link would sign the owner out.
export async function GET(request: NextRequest) {
  const session = await readSessionToken(request.cookies.get(SESSION_COOKIE)?.value);
  if (session) {
    const acc = await getAccount(await getDb());
    if (acc && acc.sessionVersion === session.version) return NextResponse.redirect(new URL("/", request.url));
  }
  const res = NextResponse.redirect(new URL("/login?expired=1", request.url));
  res.cookies.set(SESSION_COOKIE, "", clearedSessionCookie);
  return res;
}
