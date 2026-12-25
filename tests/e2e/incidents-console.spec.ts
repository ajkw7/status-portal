import { expect, test, type Page } from "@playwright/test";

const WEBHOOK_INCIDENT = "inc-webhook-delay";

const ADMIN = { email: "admin@status.local", password: "AdminPass123!" };
const OPERATOR = { email: "operator@status.local", password: "OperatorPass123!" };

async function signIn(page: Page, account = ADMIN) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(account.email);
  await page.getByLabel("Password").fill(account.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

async function createIncident(page: Page, data: Record<string, unknown>) {
  const response = await page.request.post("/api/incidents", {
    data: {
      severity: "minor",
      impactSummary: "Impact text",
      message: "First message",
      ...data,
    },
  });
  expect(response.status()).toBe(201);
  return ((await response.json()) as { incident: { id: string } }).incident.id;
}

const setStatus = (page: Page, id: string, status: string) =>
  page.request.patch(`/api/incidents/${id}`, {
    data: { status, message: "Changed elsewhere" },
  });

async function savedPostmortem(page: Page, id: string) {
  const response = await page.request.get(`/api/incidents/${id}`);
  return (await response.json()).incident.postmortemDetail;
}

test("operators write drafts, and cannot publish or read the audit log", async ({
  page,
}) => {
  await signIn(page, OPERATOR);
  await expect(page.getByRole("link", { name: "Audit Log" })).toHaveCount(0);
  await page.goto("/admin/audit");
  await expect(page.getByText("Only admins can read the audit log.")).toBeVisible();

  const id = await createIncident(page, { title: "Draft by an operator" });
  await page.goto("/admin/incidents?q=Draft+by+an+operator");
  const row = page.getByTestId(`incident-row-${id}`);
  await row.getByRole("button", { name: "Write Postmortem" }).click();
  await expect(row.getByText("An admin can publish the draft.")).toBeVisible();
  await expect(row.getByLabel("Publish publicly")).toHaveCount(0);
  await row.getByLabel("Postmortem summary").fill("Draft summary");
  await row.getByLabel("Postmortem root cause").fill("Draft root cause");
  await row.getByRole("button", { name: "Save Draft" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Saved draft postmortem." })
  ).toBeVisible();
  await setStatus(page, id, "resolved");

  await page.goto("/admin/incidents?q=Webhook");
  const publishedRow = page.getByTestId(`incident-row-${WEBHOOK_INCIDENT}`);
  await expect(publishedRow.getByRole("link", { name: /View public/ })).toBeVisible();
  await expect(publishedRow.getByRole("button", { name: /Postmortem/ })).toHaveCount(0);
});

test.describe("Incidents console", () => {
  test.beforeEach(({ page }) => signIn(page));

  test("edits a postmortem without losing anything", async ({ page }) => {
    const before = await savedPostmortem(page, WEBHOOK_INCIDENT);
    await page.goto("/admin/incidents?q=Webhook");
    const row = page.getByTestId(`incident-row-${WEBHOOK_INCIDENT}`);

    // A failure to load must not offer an empty editor.
    await page.route(`**/api/incidents/${WEBHOOK_INCIDENT}`, (route) =>
      route.fulfill({ status: 500, body: "{}" })
    );
    await row.getByRole("button", { name: "Edit Postmortem" }).click();
    await expect(row.getByRole("alert")).toContainText("could not be loaded");
    await expect(row.getByLabel("Postmortem summary")).toHaveCount(0);
    await page.unroute(`**/api/incidents/${WEBHOOK_INCIDENT}`);
    await row.getByRole("button", { name: "Try again" }).click();

    await expect(row.getByLabel("Postmortem summary")).toHaveValue(before.summary);
    await expect(row.getByLabel("Postmortem root cause")).toHaveValue(
      before.rootCause
    );
    await expect(row.getByLabel("Postmortem impact details")).toHaveValue(
      before.impactDetails
    );
    await expect(row.getByLabel("Publish publicly")).toBeChecked();
    await expect(row.getByLabel("Action item 3 title")).toHaveValue(
      before.actionItems[2].title
    );

    await row.getByLabel("Action item 2 status").selectOption("done");
    await row.getByRole("button", { name: "Remove action item 3" }).click();
    await row.getByRole("button", { name: "Add action item" }).click();
    await row.getByLabel("Action item 3 title").fill("Write a runbook");
    await row.getByRole("button", { name: "Publish Postmortem" }).click();
    await expect(row.getByRole("alert")).toContainText("needs a title and an owner");
    await row.getByLabel("Action item 3 owner").fill("SRE");
    await row.getByRole("button", { name: "Publish Postmortem" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Published postmortem at" })
    ).toBeVisible();

    const after = await savedPostmortem(page, WEBHOOK_INCIDENT);
    expect(after).toEqual({
      ...before,
      updatedAt: after.updatedAt,
      actionItems: [
        before.actionItems[0],
        { ...before.actionItems[1], status: "done" },
        { title: "Write a runbook", owner: "SRE", status: "open" },
      ],
    });
  });

  test("starts a new postmortem as a draft and reports a conflict", async ({
    page,
    browser,
  }) => {
    const id = await createIncident(page, { title: "Conflict check" });
    await setStatus(page, id, "resolved");
    await page.goto("/admin/incidents?q=Conflict+check");
    const row = page.getByTestId(`incident-row-${id}`);
    await row.getByRole("button", { name: "Write Postmortem" }).click();
    await expect(row.getByLabel("Publish publicly")).not.toBeChecked();
    await expect(row.getByLabel("Action item 1 title")).toHaveCount(0);
    await row.getByLabel("Postmortem summary").fill("My own summary");
    await row.getByLabel("Postmortem root cause").fill("My own root cause");

    const other = await page.request.put(`/api/incidents/${id}/postmortem`, {
      data: {
        title: "Written by a colleague",
        summary: "Colleague summary",
        rootCause: "Colleague cause",
        impactDetails: "Colleague impact",
        actionItems: [],
      },
    });
    expect(other.status()).toBe(200);

    await row.getByRole("button", { name: "Save Draft" }).click();
    await expect(row.getByRole("alert")).toContainText("Nothing was saved");
    await expect(row.getByLabel("Postmortem summary")).toHaveValue("My own summary");
    expect((await savedPostmortem(page, id)).summary).toBe("Colleague summary");

    // The draft is visible here, but not to the public.
    const visitor = await browser.newContext();
    for (const path of [
      `/api/incidents/${id}`,
      `/incidents/${id}`,
      "/api/incidents",
      "/api/v1/status.json",
      "/",
      "/rss.xml",
    ]) {
      const text = await (await visitor.request.get(path)).text();
      expect(text).toContain("Conflict check");
      expect(text).not.toMatch(/colleague/i);
    }
    const draftPage = await visitor.request.get("/postmortems/written-by-a-colleague");
    expect(draftPage.status()).toBe(404);
    await visitor.close();

    await row.getByRole("button", { name: /load the current version/ }).click();
    await expect(row.getByLabel("Postmortem summary")).toHaveValue(
      "Colleague summary"
    );
  });

  test("says which components were restored", async ({ page }) => {
    const affected = { applyComponentStatus: "partial_outage" };
    const first = await createIncident(page, {
      title: "Restore check one",
      componentIds: ["comp-db", "comp-email"],
      ...affected,
    });
    const second = await createIncident(page, {
      title: "Restore check two",
      componentIds: ["comp-db"],
      ...affected,
    });
    await page.goto("/admin/incidents?q=Restore+check+one");
    const row = page.getByTestId(`incident-row-${first}`);
    await row.getByRole("button", { name: "Update / Resolve" }).click();
    await row.getByLabel(/New status for/).selectOption("resolved");
    await row.getByLabel(/Update message for/).fill("Done");
    await row.getByRole("button", { name: "Post Update" }).click();
    await expect(page.getByRole("status")).toContainText(
      "Restored to Operational: Email Notifications. Not restored, because another open incident affects them: Primary Database."
    );
    await page.request.patch(`/api/incidents/${second}`, {
      data: {
        status: "resolved",
        message: "Done",
        restoreComponentsOnResolve: true,
      },
    });
  });

  test("does not reopen an incident from an outdated view", async ({ page }) => {
    const id = await createIncident(page, { title: "Outdated view" });
    await page.goto("/admin/incidents?q=Outdated+view");
    const row = page.getByTestId(`incident-row-${id}`);
    await row.getByRole("button", { name: "Update / Resolve" }).click();
    await setStatus(page, id, "resolved");
    await row.getByLabel(/Update message for/).fill("Still looking");
    await row.getByRole("button", { name: "Post Update" }).click();
    await expect(row.getByRole("alert")).toContainText("now Resolved");
    await expect(row.getByLabel(/Update message for/)).toHaveValue("Still looking");
    const detail = await (await page.request.get(`/api/incidents/${id}`)).json();
    expect(detail.incident.status).toBe("resolved");
  });

  test("keeps every typed character in the search box", async ({ page }) => {
    // Server responses that arrive while typing must not reset the box.
    await page.route(
      (url) => url.searchParams.has("_rsc"),
      async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 150));
        await route.continue();
      }
    );
    await page.goto("/admin/incidents");
    const search = page.getByLabel("Search incidents");
    for (const delay of [40, 350]) {
      await search.fill("");
      await search.pressSequentially("webhook del", { delay });
      await expect(page).toHaveURL(/q=webhook\+del(&|$)/);
      await expect(search).toHaveValue("webhook del");
    }
    await expect(
      page.getByTestId(`incident-row-${WEBHOOK_INCIDENT}`)
    ).toBeVisible();

    await page.getByRole("link", { name: "Incidents", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/incidents$/);
    await expect(search).toHaveValue("");
    await page.goBack();
    await expect(search).toHaveValue("webhook del");
    await page.goForward();
    await expect(search).toHaveValue("");

    await search.fill("webhook");
    await expect(page).toHaveURL(/q=webhook/);
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(search).toHaveValue("");
    await expect(page).toHaveURL(/\/admin\/incidents$/);

    // A search that still waits must not cancel or change a slow navigation.
    await page.unrouteAll();
    await page.route(
      (url) => url.searchParams.has("_rsc"),
      async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 800));
        await route.continue();
      }
    );
    await search.pressSequentially("abc");
    await page.getByRole("link", { name: "Audit Log", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/audit$/);
    await page.waitForTimeout(500);
    await expect(page).toHaveURL(/\/admin\/audit$/);
  });

  test("returns from a page past the end, and counts all active incidents", async ({
    page,
  }) => {
    const ids: string[] = [];
    for (let i = 0; i < 7; i += 1) {
      ids.push(await createIncident(page, { title: `Paging check ${i}` }));
    }
    const snapshot = await (await page.request.get("/api/v1/status.json")).json();
    expect(snapshot.activeIncidents.length).toBeGreaterThan(5);
    // The five newest incidents are resolved, so a tile that looks only at
    // them would miss the rest.
    for (let i = 0; i < 5; i += 1) {
      const id = await createIncident(page, { title: `Paging done ${i}` });
      await setStatus(page, id, "resolved");
    }
    await page.goto("/admin");
    await expect(
      page.getByText("Active Incidents", { exact: true }).locator("..")
    ).toContainText(String(snapshot.activeIncidents.length));

    await page.goto("/admin/incidents?q=Paging+check&page=4");
    await expect(page).toHaveURL(/page=1/);
    await expect(page.getByTestId(`incident-row-${ids[0]}`)).toBeVisible();
    for (const id of ids) {
      await setStatus(page, id, "resolved");
    }
  });
});
