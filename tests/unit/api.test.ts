import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getAudit } from "@/app/api/audit/route";
import { PATCH as patchComponent } from "@/app/api/components/[id]/route";
import {
  GET as getIncident,
  PATCH as patchIncident,
} from "@/app/api/incidents/[id]/route";
import { PUT as putPostmortem } from "@/app/api/incidents/[id]/postmortem/route";
import {
  GET as listIncidentsRoute,
  POST as createIncident,
} from "@/app/api/incidents/route";
import { GET as statusJson } from "@/app/api/v1/status.json/route";
import { GET as rss } from "@/app/rss.xml/route";
import { getDb, withTransaction } from "@/db/client";
import { auditLogs, components, incidents, postmortems } from "@/db/schema";
import { createSession, SESSION_COOKIE_NAME } from "@/lib/auth";
import {
  countActiveIncidents,
  getPostmortemBySlug,
  getPublicStatusSnapshot,
} from "@/lib/queries";
import {
  addComponent,
  addTestAdmin,
  addTestUser,
  TEST_ADMIN,
  TEST_USER,
  useTemporaryDatabase,
} from "./test-db";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      jar.has(name) ? { name, value: jar.get(name) } : undefined,
  }),
}));

let database: ReturnType<typeof useTemporaryDatabase>;
let sessionToken: string;

beforeEach(async () => {
  database = useTemporaryDatabase();
  await addTestUser();
  await addTestAdmin();
  await addComponent("comp-a");
  await addComponent("comp-b");
  sessionToken = (await createSession(TEST_USER.id)).rawToken;
  jar.set(SESSION_COOKIE_NAME, sessionToken);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  jar.clear();
  database.remove();
});

const request = (body?: unknown, url = "http://127.0.0.1:3000/x") =>
  new Request(
    url,
    body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }
  );
const params = (id: string) => ({ params: Promise.resolve({ id }) });

async function open(extra: Record<string, unknown> = {}): Promise<string> {
  const response = await createIncident(
    request({
      title: "Some outage",
      severity: "major",
      impactSummary: "Impact text",
      message: "First message",
      ...extra,
    })
  );
  expect(response.status).toBe(201);
  return (await response.json()).incident.id;
}

async function update(id: string, body: Record<string, unknown>) {
  const response = await patchIncident(
    request({ message: "An update", ...body }),
    params(id)
  );
  return { status: response.status, body: await response.json() };
}

const resolve = (id: string) =>
  update(id, { status: "resolved", restoreComponentsOnResolve: true });

async function savePostmortem(id: string, extra: Record<string, unknown> = {}) {
  const response = await putPostmortem(
    request({
      title: "SECRET title",
      summary: "SECRET summary",
      rootCause: "SECRET cause",
      impactDetails: "SECRET impact",
      actionItems: [{ title: "SECRET task", owner: "Bob", status: "in_progress" }],
      published: false,
      ...extra,
    }),
    params(id)
  );
  return { status: response.status, body: await response.json() };
}

const signInAsAdmin = async () =>
  jar.set(SESSION_COOKIE_NAME, (await createSession(TEST_ADMIN.id)).rawToken);

const statusOf = async (id: string) =>
  (await (await getDb()).select().from(components).where(eq(components.id, id)))[0]
    ?.status;

describe("postmortem drafts", () => {
  it("are invisible without a session, in every public output", async () => {
    const active = await open();
    const resolved = await open();
    await savePostmortem(active);
    await savePostmortem(resolved);
    await resolve(resolved);

    jar.clear();
    const outputs = [
      await (await getIncident(request(), params(active))).text(),
      await (await getIncident(request(), params(resolved))).text(),
      await (await listIncidentsRoute(request())).text(),
      await (await statusJson()).text(),
      await (await rss(request())).text(),
      JSON.stringify(await getPublicStatusSnapshot()),
    ];
    for (const output of outputs) {
      expect(output).toContain("Some outage");
      expect(output).not.toMatch(/secret/i);
    }
    expect(await getPostmortemBySlug("secret-title")).toBeNull();

    jar.set(SESSION_COOKIE_NAME, "not a session");
    expect(
      await (await getIncident(request(), params(active))).text()
    ).not.toMatch(/secret/i);
  });

  it("are available to a signed-in user", async () => {
    const id = await open();
    await savePostmortem(id);
    const detail = await (await getIncident(request(), params(id))).json();
    expect(detail.incident.postmortemDetail).toMatchObject({
      rootCause: "SECRET cause",
      published: false,
    });
    const list = await (await listIncidentsRoute(request())).json();
    expect(list.items[0].postmortem.title).toBe("SECRET title");
  });

  it("become public when published", async () => {
    const id = await open();
    await signInAsAdmin();
    expect((await savePostmortem(id, { published: true })).status).toBe(200);
    jar.clear();
    expect(await (await getIncident(request(), params(id))).text()).toContain(
      "SECRET cause"
    );
  });
});

describe("saving a postmortem", () => {
  it("refuses to overwrite a version the author has not seen", async () => {
    const id = await open();
    const first = await savePostmortem(id, { expectedUpdatedAt: null });
    expect(first.status).toBe(200);
    const seen = first.body.postmortem.updatedAt;

    expect(
      (await savePostmortem(id, { expectedUpdatedAt: seen, summary: "By Alice" })).status
    ).toBe(200);
    for (const stale of [{ expectedUpdatedAt: seen }, { expectedUpdatedAt: null }, {}]) {
      const response = await savePostmortem(id, { ...stale, summary: "By Bob" });
      expect(response.status).toBe(409);
      expect(response.body.conflict).toBe(true);
    }
    const rows = await (await getDb()).select().from(postmortems);
    expect(rows.map((r) => r.summary)).toEqual(["By Alice"]);
  });
});

describe("roles", () => {
  it("leave publishing to admins, and what is published", async () => {
    const id = await open();
    expect((await savePostmortem(id, { published: true })).status).toBe(403);
    expect(await (await getDb()).select().from(postmortems)).toEqual([]);
    const draft = await savePostmortem(id);
    expect(draft.status).toBe(200);

    await signInAsAdmin();
    const published = await savePostmortem(id, {
      published: true,
      expectedUpdatedAt: draft.body.postmortem.updatedAt,
    });
    expect(published.status).toBe(200);

    jar.set(SESSION_COOKIE_NAME, sessionToken);
    const expectedUpdatedAt = published.body.postmortem.updatedAt;
    for (const change of [{ published: true, summary: "Changed" }, { published: false }]) {
      const refused = await savePostmortem(id, { ...change, expectedUpdatedAt });
      expect(refused.status).toBe(403);
      expect(refused.body.error).toContain("admin");
    }
    const [row] = await (await getDb()).select().from(postmortems);
    expect(row).toMatchObject({ published: true, summary: "SECRET summary" });
  });

  it("leave the audit log to admins", async () => {
    await open();
    const read = () => getAudit(request(undefined, "http://x/api/audit"));
    expect((await read()).status).toBe(403);
    await signInAsAdmin();
    expect((await (await read()).json()).total).toBe(1);
    jar.clear();
    expect((await read()).status).toBe(401);
  });
});

describe("resolving an incident", () => {
  it("restores only components without another open incident", async () => {
    const outage = { applyComponentStatus: "major_outage" };
    const first = await open({ componentIds: ["comp-a", "comp-b"], ...outage });
    const second = await open({ componentIds: ["comp-a"], ...outage });

    const { body } = await resolve(first);
    expect(body.components).toEqual({
      restored: [{ id: "comp-b", name: "Name of comp-b" }],
      stillAffected: [{ id: "comp-a", name: "Name of comp-a" }],
    });
    expect(await statusOf("comp-a")).toBe("major_outage");
    expect(await statusOf("comp-b")).toBe("operational");

    await resolve(second);
    expect(await statusOf("comp-a")).toBe("operational");
  });

  it("does not restore again with a note on a resolved incident", async () => {
    const id = await open({ componentIds: ["comp-a"] });
    await resolve(id);
    await patchComponent(request({ status: "major_outage" }), params("comp-a"));
    const note = await resolve(id);
    expect(note.status).toBe(200);
    expect(note.body.components).toBeNull();
    expect(await statusOf("comp-a")).toBe("major_outage");
  });

  it("cannot be undone by a tab that has not seen it", async () => {
    const id = await open();
    await resolve(id);
    for (const body of [
      { status: "investigating" },
      { status: "investigating", expectedStatus: "investigating" },
      { status: "monitoring", expectedStatus: "investigating" },
    ]) {
      const response = await update(id, body);
      expect(response.status).toBe(409);
      expect(response.body.currentStatus).toBe("resolved");
    }
    const reopened = await update(id, {
      status: "investigating",
      expectedStatus: "resolved",
    });
    expect(reopened.status).toBe(200);
    expect(reopened.body.incident.resolvedAt).toBeNull();
  });
});

describe("uptime", () => {
  it("follows status changes made directly and through incidents", async () => {
    const today = async (id: string) =>
      (await getPublicStatusSnapshot()).components
        .find((c) => c.id === id)
        ?.uptimeDays.at(-1)?.status;
    expect(await today("comp-a")).toBe("operational");
    await patchComponent(request({ status: "partial_outage" }), params("comp-a"));
    const id = await open({
      componentIds: ["comp-b"],
      applyComponentStatus: "major_outage",
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await resolve(id);
    expect(await today("comp-a")).toBe("partial_outage");
    expect(await today("comp-b")).toBe("major_outage");
  });
});

describe("overall status", () => {
  it("takes active incidents into account", async () => {
    const overall = async () => (await getPublicStatusSnapshot()).overallStatus;
    expect(await overall()).toBe("operational");
    const minor = await open({ severity: "minor" });
    expect(await overall()).toBe("degraded_performance");
    const critical = await open({ severity: "critical" });
    expect(await overall()).toBe("major_outage");
    await resolve(critical);
    await resolve(minor);
    expect(await overall()).toBe("operational");
  });
});

describe("writes", () => {
  it("leave nothing behind when a component does not exist", async () => {
    const response = await createIncident(
      request({
        title: "Partial",
        severity: "major",
        impactSummary: "Impact text",
        message: "First message",
        componentIds: ["comp-a", "nope"],
      })
    );
    expect(response.status).toBe(400);
    expect((await response.json()).error).toContain("nope");
    expect(await (await getDb()).select().from(incidents)).toEqual([]);
  });

  it("leave nothing behind when the audit record fails", async () => {
    const id = await open({ componentIds: ["comp-a"], applyComponentStatus: "major_outage" });
    await withTransaction((tx) =>
      tx.run(
        "CREATE TRIGGER no_audit BEFORE INSERT ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit failed'); END"
      )
    );
    await expect(resolve(id)).rejects.toThrow(/audit failed/);
    await expect(open()).rejects.toThrow(/audit failed/);
    await expect(savePostmortem(id)).rejects.toThrow(/audit failed/);
    await expect(
      patchComponent(request({ status: "maintenance" }), params("comp-a"))
    ).rejects.toThrow(/audit failed/);
    const db = await getDb();
    expect((await db.select().from(incidents)).map((i) => i.status)).toEqual([
      "investigating",
    ]);
    expect(await db.select().from(postmortems)).toEqual([]);
    expect(await statusOf("comp-a")).toBe("major_outage");
  });

  it("succeed when many arrive at once", async () => {
    const ids = await Promise.all(
      Array.from({ length: 25 }, () => open({ componentIds: ["comp-a"] }))
    );
    expect(new Set(ids).size).toBe(25);
    expect(await countActiveIncidents()).toBe(25);
  });

  it("audit component changes made through incidents", async () => {
    const id = await open({
      componentIds: ["comp-a", "comp-b"],
      applyComponentStatus: "major_outage",
    });
    await patchComponent(request({ status: "operational" }), params("comp-b"));
    await resolve(id);
    const rows = await (await getDb())
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.targetType, "component"));
    const viaIncident = rows
      .map((r) => ({ target: r.targetId, ...JSON.parse(r.detailsJson) }))
      .filter((d) => d.incidentId === id)
      .map((d) => `${d.target} ${d.from} ${d.to}`);
    expect(viaIncident.sort()).toEqual([
      "comp-a major_outage operational",
      "comp-a operational major_outage",
      "comp-b operational major_outage",
    ]);
  });
});

describe("incident search", () => {
  it("takes %, _ and backslash literally", async () => {
    await open({ title: "Load at 100%" });
    await open({ title: "snake_case job" });
    await open({ title: "C:\\temp full" });
    const search = async (q: string) =>
      (
        await (
          await listIncidentsRoute(
            request(undefined, `http://x/api?q=${encodeURIComponent(q)}`)
          )
        ).json()
      ).items.map((i: { title: string }) => i.title);
    expect(await search("%")).toEqual(["Load at 100%"]);
    expect(await search("_")).toEqual(["snake_case job"]);
    expect(await search("\\")).toEqual(["C:\\temp full"]);
    expect(await search("LOAD")).toEqual(["Load at 100%"]);
  });
});

describe("RSS feed", () => {
  const feed = async () => (await rss(request())).text();
  const guids = (xml: string) =>
    [...xml.matchAll(/<guid[^>]*>([^<]+)</g)].map((m) => m[1]);

  it("has one item with a stable guid per incident update", async () => {
    const id = await open({ message: "We are looking" });
    const before = guids(await feed());
    expect(before).toHaveLength(1);
    await update(id, { status: "monitoring", message: "A fix is out" });

    vi.stubEnv("PUBLIC_BASE_URL", "https://status.example.com/");
    const xml = await feed();
    expect(xml).toContain("<description>We are looking</description>");
    expect(xml).toContain("<description>A fix is out</description>");
    const after = guids(xml);
    expect(new Set(after).size).toBe(2);
    expect(after).toContain(before[0]);
    expect(xml).toContain(`<link>https://status.example.com/incidents/${id}</link>`);
    expect(xml).not.toContain("127.0.0.1");
  });

  it("stays valid XML with control characters in a title", async () => {
    await open({ title: "Broken \u0008\u000B title \u{1F525}" });
    const xml = await feed();
    expect(xml).toContain("Broken  title \u{1F525}");
    expect(xml).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/);
  });
});
