import { spawn } from "node:child_process";
import { createClient } from "@libsql/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, getDb, withTransaction } from "@/db/client";
import {
  componentStatusEvents,
  dailyUptime,
  incidentComponents,
  users,
} from "@/db/schema";
import { getPublicStatusSnapshot } from "@/lib/queries";
import { DAY_MS, formatDay } from "@/lib/uptime";
import { addComponent, addTestUser, useTemporaryDatabase } from "./test-db";

let database: ReturnType<typeof useTemporaryDatabase>;
beforeEach(() => {
  database = useTemporaryDatabase();
});
afterEach(() => database.remove());

const newUser = (n: number) => ({
  id: `u${n}`,
  email: `u${n}@example.test`,
  name: "U",
  role: "operator" as const,
  passwordHash: "x:x",
  createdAt: 1,
});

describe("withTransaction", () => {
  it("rolls everything back on an error", async () => {
    await expect(
      withTransaction(async (tx) => {
        await tx.insert(users).values(newUser(1));
        throw new Error("boom");
      })
    ).rejects.toThrow("boom");
    expect(await (await getDb()).select().from(users)).toEqual([]);
  });

  it("enforces foreign keys, also after earlier transactions", async () => {
    for (let n = 0; n < 3; n += 1) {
      await withTransaction((tx) => tx.insert(users).values(newUser(n)));
      await expect(
        withTransaction((tx) =>
          tx
            .insert(incidentComponents)
            .values({ incidentId: "none", componentId: "none" })
        )
      ).rejects.toThrow(/FOREIGN KEY/);
    }
    const db = await getDb();
    expect(await db.select().from(users)).toHaveLength(3);
  });

  it("runs concurrent transactions one after the other, without lock errors", async () => {
    await Promise.all(
      Array.from({ length: 30 }, (_, n) =>
        withTransaction(async (tx) => {
          await tx.insert(users).values(newUser(n));
          await new Promise((resolve) => setTimeout(resolve, 2));
          await (await getDb()).select().from(users);
          await tx.update(users).set({ name: `N${n}` });
        })
      )
    );
    const rows = await (await getDb()).select().from(users);
    expect(rows).toHaveLength(30);
    expect(new Set(rows.map((r) => r.name)).size).toBe(1);
  });

  it("waits for another process that holds the lock", async () => {
    await getDb();
    const child = spawn(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `import { createClient } from "@libsql/client";
         const c = createClient({ url: process.env.DATABASE_URL });
         await c.execute("BEGIN EXCLUSIVE");
         console.log("locked");
         setTimeout(async () => { await c.execute("COMMIT"); process.exit(0); }, 700);`,
      ],
      { stdio: ["ignore", "pipe", "inherit"] }
    );
    const exited = new Promise((resolve) => child.once("exit", resolve));
    await new Promise((resolve) => child.stdout.once("data", resolve));
    await withTransaction((tx) => tx.insert(users).values(newUser(1)));
    await exited;
    expect(await (await getDb()).select().from(users)).toHaveLength(1);
  });
});

describe("ensureSchema", () => {
  it("tries again after a failure", async () => {
    const blocker = createClient({ url: process.env.DATABASE_URL! });
    await blocker.execute("CREATE VIEW daily_uptime AS SELECT 1 AS id");
    await expect(getDb()).rejects.toThrow();
    await blocker.execute("DROP VIEW daily_uptime");
    blocker.close();
    expect(await (await getDb()).select().from(users)).toEqual([]);
  });

  it("upgrades a database without status events and keeps its history", async () => {
    const now = Date.now();
    const changedAt = now - 5 * DAY_MS;
    const day = (offset: number) => formatDay(now - offset * DAY_MS);
    await addTestUser();
    await addComponent("comp-old", "major_outage", changedAt);
    await addComponent("comp-seeded-today", "operational", now - 1000);
    await withTransaction((tx) =>
      tx.insert(dailyUptime).values([
        { id: "1", componentId: "comp-old", day: day(20), status: "partial_outage", uptimePct: 96.2 },
        { id: "2", componentId: "comp-old", day: day(8), status: "operational", uptimePct: 100 },
        { id: "3", componentId: "comp-seeded-today", day: day(0), status: "degraded_performance", uptimePct: 97.4 },
      ])
    );
    closeDb();
    const raw = createClient({ url: process.env.DATABASE_URL! });
    for (const stmt of [
      "DROP TRIGGER components_status_insert",
      "DROP TRIGGER components_status_update",
      "DROP TABLE component_status_events",
      "DROP TABLE known_devices",
    ]) {
      await raw.execute(stmt);
    }
    raw.close();

    const { components } = await getPublicStatusSnapshot();
    const old = components.find((c) => c.id === "comp-old")!;
    expect(old.uptimeDays).toHaveLength(90);
    const statusOf = (offset: number) =>
      old.uptimeDays.find((d) => d.day === day(offset));
    expect(statusOf(20)).toMatchObject({ status: "partial_outage", uptimePct: 96.2 });
    expect(statusOf(8)).toMatchObject({ status: "operational", uptimePct: 100 });
    expect(statusOf(6)).toMatchObject({ status: null, uptimePct: null });
    expect(statusOf(4)).toMatchObject({ status: "major_outage", uptimePct: 0 });
    const seeded = components.find((c) => c.id === "comp-seeded-today")!;
    expect(seeded.uptimeDays[89]).toMatchObject({ status: "degraded_performance" });

    const db = await getDb();
    expect(await db.select().from(dailyUptime)).toHaveLength(3);
    closeDb();
    const events = await (await getDb()).select().from(componentStatusEvents);
    expect(events).toHaveLength(2);
  });

  it("warns in production about demo accounts with their published password", async () => {
    const { runSeed } = await import("@/db/seed");
    await runSeed();
    closeDb();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubEnv("NODE_ENV", "production");
    try {
      await getDb();
      await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(2), 3000);
      expect(warn.mock.calls[0]?.[0]).toContain("demo account");
    } finally {
      vi.unstubAllEnvs();
      warn.mockRestore();
    }
  });
});
