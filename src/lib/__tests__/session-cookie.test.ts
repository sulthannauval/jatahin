import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../db/schema";
import type { DB } from "../db";

// The account the expired route compares the cookie with (session version 1, then 2 after "sign out everywhere").
const testDb = vi.hoisted(() => ({ db: null as unknown as DB }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ getDb: async () => testDb.db }));

// Production names the cookie __Host-mf_session. A browser only drops such a cookie when the clearing
// Set-Cookie is also Secure with Path=/; before this was fixed it kept the old token, and a session ended
// elsewhere bounced between the app and /login forever.
const BASE = "https://jatahin.test";

describe("clearing the session cookie in production", () => {
  let mod: {
    session: typeof import("../auth/session");
    proxy: typeof import("../../proxy").proxy;
    expired: typeof import("../../app/auth/expired/route").GET;
  };

  beforeAll(async () => {
    const client = new PGlite();
    await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
    testDb.db = drizzle(client, { schema }) as unknown as DB;
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SESSION_SECRET", "x".repeat(40));
    vi.resetModules();
    mod = {
      session: await import("../auth/session"),
      proxy: (await import("../../proxy")).proxy,
      expired: (await import("../../app/auth/expired/route")).GET,
    };
    const { createAccount } = await import("../auth/account");
    await createAccount(testDb.db, "me@example.com", "scrypt:x");
  }, 60000);
  afterAll(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  const request = async (path: string, version = 1) => {
    const { token } = await mod.session.createSessionToken(version);
    return new NextRequest(BASE + path, { headers: { cookie: `__Host-mf_session=${token}` } });
  };
  const cleared = (res: Response) => {
    const c = res.headers.get("set-cookie") ?? "";
    return c.startsWith("__Host-mf_session=;") && /Secure/i.test(c) && /Path=\//.test(c) && /Max-Age=0/i.test(c);
  };

  it("keeps a current session when /auth/expired is opened from a link", async () => {
    const res = await mod.expired(await request("/auth/expired"));
    expect(res.headers.get("location")).toBe(`${BASE}/`);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("drops the cookie when a session has ended", async () => {
    const { bumpSessionVersion } = await import("../auth/account");
    await bumpSessionVersion(testDb.db);
    const res = await mod.expired(await request("/auth/expired", 1));
    expect(res.headers.get("location")).toBe(`${BASE}/login?expired=1`);
    expect(cleared(res)).toBe(true);
  });

  it("drops a cookie that isn't a valid token", async () => {
    const res = await mod.expired(new NextRequest(BASE + "/auth/expired", { headers: { cookie: "__Host-mf_session=junk" } }));
    expect(res.headers.get("location")).toBe(`${BASE}/login?expired=1`);
    expect(cleared(res)).toBe(true);
  });

  it("lets /login?expired=1 through without clearing the cookie or sending it back to the app", async () => {
    const res = await mod.proxy(await request("/login?expired=1"));
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("still sends a signed-in visitor from /login to the app", async () => {
    const res = await mod.proxy(await request("/login"));
    expect(res.headers.get("location")).toBe(`${BASE}/`);
  });
});
