import { expect, test } from "@playwright/test";

test.describe("Operator console lifecycle", () => {
  test("redirects unauthenticated /admin access to /login", async ({ page }) => {
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/login/);
    await expect(
      page.getByRole("heading", { name: "Operator Console Sign In" })
    ).toBeVisible();
  });

  test("supports optimistic updates with rollback, URL filters, and incident-to-public flow", async ({
    page,
    browser,
  }) => {
    await page.goto("/login");
    await page.getByLabel("Email address").fill("admin@status.local");
    await page.getByLabel("Password").fill("AdminPass123!");
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL(/\/admin$/);
    await expect(
      page.getByRole("heading", { name: "Component Status Controls" })
    ).toBeVisible();

    // Optimistic update succeeds and persists after reload
    const apiSelect = page.getByLabel("Status for Public API");
    await apiSelect.selectOption("operational");
    await expect(
      page.getByRole("status").filter({ hasText: "Updated Public API to Operational." })
    ).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Status for Public API")).toHaveValue("operational");

    // Optimistic rollback when API returns 500
    await page.route("**/api/components/comp-api", async (route) => {
      if (route.request().method() === "PATCH") {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: "Simulated server failure" }),
        });
        return;
      }
      await route.continue();
    });

    await page.getByLabel("Status for Public API").selectOption("major_outage");
    await expect(
      page.getByRole("alert").filter({ hasText: "Simulated server failure" })
    ).toBeVisible();
    await expect(page.getByLabel("Status for Public API")).toHaveValue("operational");
    await page.unroute("**/api/components/comp-api");

    // Navigate to incidents console & verify URL-synced filter persistence
    await page.getByRole("link", { name: "Incidents", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/incidents/);

    await page.getByLabel("Filter by status").selectOption("resolved");
    await page.getByLabel("Filter by severity").selectOption("major");
    await expect(page).toHaveURL(/status=resolved/);
    await expect(page).toHaveURL(/severity=major/);

    await page.reload();
    await expect(page.getByLabel("Filter by status")).toHaveValue("resolved");
    await expect(page.getByLabel("Filter by severity")).toHaveValue("major");
    await expect(page.getByText("Delayed Webhook Deliveries")).toBeVisible();

    await page.getByRole("button", { name: "Clear filters" }).click();

    // Full cross-role workflow: create -> resolve -> publish postmortem -> verify public SSR
    const incidentTitle = "E2E Cache Node Outage";
    await page.getByLabel("Title", { exact: true }).fill(incidentTitle);
    await page.getByLabel("Severity", { exact: true }).selectOption("critical");
    await page.getByLabel("Impact summary", { exact: true }).fill("Cache misses causing slow responses.");
    await page.getByLabel("Initial update message", { exact: true }).fill("Investigating cache cluster failover.");
    await page.getByRole("button", { name: "Edge CDN", exact: true }).click();
    await page.getByRole("button", { name: "Create Incident", exact: true }).click();

    await expect(
      page.getByRole("status").filter({ hasText: `Created incident "${incidentTitle}".` })
    ).toBeVisible();

    const row = page.locator("article").filter({ hasText: incidentTitle });
    await row.getByRole("button", { name: "Update / Resolve" }).click();
    await row.getByLabel(`New status for ${incidentTitle}`).selectOption("resolved");
    await row
      .getByLabel(`Update message for ${incidentTitle}`)
      .fill("Cache nodes recovered and traffic stabilized.");
    await row.getByRole("button", { name: "Post Update" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: `Updated "${incidentTitle}" to Resolved.` })
    ).toBeVisible();

    await row.getByRole("button", { name: "Write Postmortem" }).click();
    await row
      .getByLabel("Postmortem summary")
      .fill("Primary cache node reboot triggered a brief latency spike.");
    await row
      .getByLabel("Postmortem root cause")
      .fill("Memory limit misconfiguration caused an OOM restart during peak load.");
    await expect(row.getByLabel("Publish publicly")).not.toBeChecked();
    await row.getByLabel("Publish publicly").check();
    await row.getByRole("button", { name: "Publish Postmortem" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Published postmortem at /postmortems/" })
    ).toBeVisible();

    // Verify in a fresh unauthenticated browser context
    const publicContext = await browser.newContext();
    const publicPage = await publicContext.newPage();
    await publicPage.goto("/");
    await expect(
      publicPage.getByRole("link", { name: incidentTitle, exact: true })
    ).toBeVisible();
    await expect(
      publicPage.getByRole("link", {
        name: `Postmortem: ${incidentTitle}`,
        exact: true,
      })
    ).toBeVisible();
    await publicPage
      .getByRole("link", { name: `Postmortem: ${incidentTitle}`, exact: true })
      .click();
    await expect(
      publicPage.getByText(
        "Memory limit misconfiguration caused an OOM restart during peak load."
      )
    ).toBeVisible();
    await publicContext.close();

    // Verify audit log records operator actions
    await page.getByRole("link", { name: "Audit Log", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/audit/);
    await expect(page.getByText("postmortem.published").first()).toBeVisible();
    await expect(page.getByText("incident.created").first()).toBeVisible();
  });
});
