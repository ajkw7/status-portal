import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { auditLogs, sessions, users } from "@/db/schema";
import { runSeed } from "@/db/seed";
import { setUser } from "@/db/set-user";
import { createSession, verifyPassword } from "@/lib/auth";
import { useTemporaryDatabase } from "./test-db";

let database: ReturnType<typeof useTemporaryDatabase>;
beforeEach(() => {
  database = useTemporaryDatabase();
});
afterEach(() => {
  vi.unstubAllEnvs();
  database.remove();
});

const findUser = async (email: string) =>
  (await (await getDb()).select().from(users).where(eq(users.email, email)))[0];

describe("setUser", () => {
  it("creates a user, then changes the password and ends its sessions", async () => {
    expect(
      await setUser({
        email: "New@Example.test",
        password: "first password 1",
        role: "admin",
        name: "New",
      })
    ).toBe("created");
    const created = (await findUser("new@example.test"))!;
    await createSession(created.id);

    expect(
      await setUser({ email: "new@example.test", password: "second password 2" })
    ).toBe("updated");
    const updated = (await findUser("new@example.test"))!;
    expect(updated).toMatchObject({ id: created.id, role: "admin", name: "New" });
    expect(await verifyPassword("second password 2", updated.passwordHash)).toBe(true);
    expect(await verifyPassword("first password 1", updated.passwordHash)).toBe(false);

    const db = await getDb();
    expect(await db.select().from(sessions)).toEqual([]);
    const audit = await db.select().from(auditLogs);
    expect(audit.map((a) => a.action)).toEqual(["user.created", "user.updated"]);
    expect(JSON.stringify(audit)).not.toContain("password 1");
  });

  it("refuses short passwords and invalid emails", async () => {
    await expect(
      setUser({ email: "a@example.test", password: "short" })
    ).rejects.toThrow(/at least 12/);
    await expect(
      setUser({ email: "nope", password: "long enough password" })
    ).rejects.toThrow(/email/);
  });
});

describe("demo seed", () => {
  it("is refused in production unless asked for", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await expect(runSeed()).rejects.toThrow(/production/);
    expect(await findUser("admin@status.local")).toBeUndefined();

    vi.stubEnv("ALLOW_DEMO_SEED", "true");
    await runSeed();
    expect(await findUser("admin@status.local")).toBeDefined();
    vi.restoreAllMocks();
  });

  it("is refused for a database with accounts of its own", async () => {
    await setUser({ email: "real@example.test", password: "a real password" });
    await expect(runSeed()).rejects.toThrow(/accounts of its own/);
    expect(await findUser("admin@status.local")).toBeUndefined();
  });

  it("can run twice", async () => {
    await runSeed();
    await runSeed();
    expect(await (await getDb()).select().from(users)).toHaveLength(2);
  });
});
