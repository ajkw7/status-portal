import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as login } from "@/app/api/auth/login/route";
import { closeDb, getDb } from "@/db/client";
import { loginAttempts } from "@/db/schema";
import { buildSessionCookieOptions, hashPassword } from "@/lib/auth";
import { getClientAddress, reserveLoginAttempt } from "@/lib/login-limiter";
import * as password from "@/lib/password";
import { addTestUser, TEST_USER, useTemporaryDatabase } from "./test-db";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      jar.has(name) ? { name, value: jar.get(name) } : undefined,
  }),
}));
vi.mock("@/lib/password", { spy: true });

const PASSWORD = "correct horse battery";
let database: ReturnType<typeof useTemporaryDatabase>;

beforeEach(async () => {
  jar.clear();
  vi.clearAllMocks();
  database = useTemporaryDatabase();
  await addTestUser(await hashPassword(PASSWORD));
});
afterEach(() => {
  vi.unstubAllEnvs();
  database.remove();
});

function attempt(email: string, pw: string, headers: Record<string, string> = {}) {
  return login(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers,
      body: JSON.stringify({ email, password: pw }),
    })
  );
}

describe("login", () => {
  it("limits failed attempts per account, whether it exists or not", async () => {
    for (const email of [TEST_USER.email, "nobody@example.test"]) {
      const responses = await Promise.all(
        Array.from({ length: 14 }, () => attempt(email, "wrong"))
      );
      const codes = responses.map((r) => r.status);
      expect(codes.filter((c) => c === 401)).toHaveLength(10);
      expect(codes.filter((c) => c === 429)).toHaveLength(4);
      const refused = responses.find((r) => r.status === 429);
      expect(Number(refused?.headers.get("retry-after"))).toBeGreaterThan(0);
    }
    expect((await attempt(TEST_USER.email, PASSWORD)).status).toBe(429);
  });

  it("keeps a browser that signed in before usable during an attack", async () => {
    const first = await attempt(TEST_USER.email, PASSWORD);
    expect(first.status).toBe(200);
    const device = /sp_device=([^;]+)/.exec(first.headers.get("set-cookie") ?? "");
    expect(device?.[1]).toBeTruthy();

    for (let i = 0; i < 12; i += 1) await attempt(TEST_USER.email, "wrong");
    expect((await attempt(TEST_USER.email, PASSWORD)).status).toBe(429);

    jar.set("sp_device", device![1]!);
    expect((await attempt(TEST_USER.email, PASSWORD)).status).toBe(200);
    // The cookie gives no unlimited attempts, and none for other accounts.
    for (let i = 0; i < 10; i += 1) await attempt(TEST_USER.email, "wrong");
    expect((await attempt(TEST_USER.email, "wrong")).status).toBe(429);
  });

  it("remembers failed attempts across a restart, but not what was typed", async () => {
    for (let i = 0; i < 10; i += 1) await attempt(TEST_USER.email, "wrong");
    closeDb();
    expect((await attempt(TEST_USER.email, PASSWORD)).status).toBe(429);
    const rows = await (await getDb()).select().from(loginAttempts);
    expect(rows).toHaveLength(10);
    expect(JSON.stringify(rows)).not.toContain(TEST_USER.email);
  });

  it("does not count successful sign-ins", async () => {
    for (let i = 0; i < 12; i += 1) {
      expect((await attempt(TEST_USER.email, PASSWORD)).status).toBe(200);
    }
  });

  it("does the same password work for unknown emails", async () => {
    await attempt("nobody@example.test", "wrong");
    expect(password.verifyPassword).toHaveBeenCalledTimes(1);
    expect(password.verifyPassword).toHaveBeenCalledWith(
      "wrong",
      password.UNKNOWN_USER_HASH
    );
    expect(password.UNKNOWN_USER_HASH.length).toBe(
      (await password.hashPassword("x")).length
    );
  });
});

describe("login limits per client", () => {
  const who = (email: string, clientAddress: string | null) => ({
    email,
    clientAddress,
    deviceKey: null,
  });
  const allowed = async (...args: Parameters<typeof reserveLoginAttempt>) =>
    (await reserveLoginAttempt(...args)).allowed;

  it("limits one client over many accounts", async () => {
    for (let i = 0; i < 30; i += 1) {
      expect(await allowed(who(`a${i}@x.test`, "1.1.1.1"), 1000)).toBe(true);
    }
    expect(await allowed(who("b@x.test", "1.1.1.1"), 1000)).toBe(false);
    expect(await allowed(who("b@x.test", "2.2.2.2"), 1000)).toBe(true);
  });

  it("does not block an account for others, and forgets after five minutes", async () => {
    for (let i = 0; i < 20; i += 1) await allowed(who("a@x.test", "1.1.1.1"), 1000);
    expect(await allowed(who("a@x.test", "1.1.1.1"), 2000)).toBe(false);
    expect(await allowed(who("a@x.test", "2.2.2.2"), 2000)).toBe(true);
    expect(await allowed(who("a@x.test", "1.1.1.1"), 302_000)).toBe(true);
  });

  it("ignores attempts from before the clock was set back", async () => {
    const later = 10_000_000;
    for (let i = 0; i < 10; i += 1) await allowed(who("a@x.test", null), later);
    expect(await allowed(who("a@x.test", null), later)).toBe(false);
    expect(await allowed(who("a@x.test", null), 1000)).toBe(true);
  });

  it("trusts X-Forwarded-For only as configured", () => {
    const headers = new Headers({ "x-forwarded-for": "6.6.6.6, 1.2.3.4, 10.0.0.1" });
    expect(getClientAddress(headers)).toBeNull();
    vi.stubEnv("TRUSTED_PROXY_HOPS", "2");
    expect(getClientAddress(headers)).toBe("1.2.3.4");
    vi.stubEnv("TRUSTED_PROXY_HOPS", "5");
    expect(getClientAddress(headers)).toBeNull();
  });
});

describe("session cookie", () => {
  it("is Secure in production unless switched off", () => {
    expect(buildSessionCookieOptions(1).secure).toBe(false);
    vi.stubEnv("NODE_ENV", "production");
    expect(buildSessionCookieOptions(1).secure).toBe(true);
    vi.stubEnv("COOKIE_SECURE", "false");
    expect(buildSessionCookieOptions(1).secure).toBe(false);
  });
});
