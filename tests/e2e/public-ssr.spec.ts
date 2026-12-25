import { expect, test } from "@playwright/test";

test.describe("Public SSR status portal", () => {
  test("renders full SSR HTML on / without client-side hydration", async ({
    request,
  }) => {
    const response = await request.get("/");
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html).toContain("System Components");
    expect(html).toMatch(/All Systems Operational|Degraded System Performance/);
    expect(html).toContain("Public API");
    expect(html).toContain("Elevated API Latency in US-East");
    expect(html).toContain("Postmortem: Delayed Webhook Deliveries");
  });

  test("serves machine-readable JSON status and valid RSS XML", async ({
    request,
  }) => {
    const jsonRes = await request.get("/api/v1/status.json");
    expect(jsonRes.status()).toBe(200);
    const snapshot = (await jsonRes.json()) as {
      overallStatus: string;
      components: { name: string }[];
      activeIncidents: { id: string }[];
    };
    expect([
      "operational",
      "degraded_performance",
      "partial_outage",
      "major_outage",
      "maintenance",
    ]).toContain(snapshot.overallStatus);
    expect(snapshot.components.length).toBeGreaterThanOrEqual(6);
    expect(snapshot.activeIncidents.length).toBeGreaterThanOrEqual(1);

    const rssRes = await request.get("/rss.xml");
    expect(rssRes.status()).toBe(200);
    expect(rssRes.headers()["content-type"]).toContain("application/rss+xml");
    const xml = await rssRes.text();
    expect(xml).toContain("<rss version=\"2.0\">");
    expect(xml).toContain("Elevated API Latency in US-East");
    expect(xml).toContain(
      "<link>https://status.example.test/incidents/inc-api-latency</link>"
    );
    expect(xml).not.toContain("127.0.0.1");
  });

  test("does not show the demo passwords in production", async ({ request }) => {
    const html = await (await request.get("/login")).text();
    expect(html).toContain("Operator Console Sign In");
    expect(html).not.toContain("AdminPass123!");
    expect(html).not.toContain("admin@status.local");
  });

  test("renders incident detail and published postmortem without console errors", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await page.goto("/");
    await page.getByRole("link", { name: "Elevated API Latency in US-East" }).click();
    await expect(page).toHaveURL(/\/incidents\/inc-api-latency/);
    await expect(
      page.getByRole("heading", { name: "Elevated API Latency in US-East" })
    ).toBeVisible();
    await expect(page.getByText("Update Timeline")).toBeVisible();

    await page.goto("/postmortems/delayed-webhook-deliveries");
    await expect(
      page.getByRole("heading", { name: "Postmortem: Delayed Webhook Deliveries" })
    ).toBeVisible();
    await expect(page.getByText("Root Cause Analysis")).toBeVisible();
    expect(errors).toEqual([]);
  });
});
