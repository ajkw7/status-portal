import { loadEnvConfig } from "@next/env";
import { eq, notInArray } from "drizzle-orm";
import { withTransaction, type DbExecutor } from "./client";
import {
  auditLogs,
  components,
  dailyUptime,
  incidentComponents,
  incidents,
  incidentUpdates,
  postmortems,
  users,
} from "./schema";
import { DEMO_ACCOUNTS } from "../lib/demo-accounts";
import type { ComponentStatus } from "../lib/domain";
import { hashPassword } from "../lib/password";
import { DAY_MS, formatDay } from "../lib/uptime";

type SeedAccount = Omit<typeof users.$inferInsert, "createdAt">;

async function seedUsers(
  db: DbExecutor,
  seedAccounts: SeedAccount[],
  now: number
): Promise<{ adminId: string }> {
  for (const account of seedAccounts) {
    await db
      .insert(users)
      .values({ ...account, createdAt: now })
      .onConflictDoNothing({ target: users.email });
  }

  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, "admin@status.local"))
    .limit(1);

  return { adminId: existing[0]?.id ?? "user-admin" };
}

async function seedComponents(db: DbExecutor, now: number) {
  const items: {
    id: string;
    slug: string;
    name: string;
    groupName: string;
    description: string;
    status: ComponentStatus;
    displayOrder: number;
  }[] = [
    {
      id: "comp-api",
      slug: "public-api",
      name: "Public API",
      groupName: "Core Platform",
      description: "REST and GraphQL gateway serving customer workloads.",
      status: "degraded_performance",
      displayOrder: 1,
    },
    {
      id: "comp-auth",
      slug: "authentication",
      name: "Authentication & SSO",
      groupName: "Core Platform",
      description: "Session issuance, OIDC federation, and token verification.",
      status: "operational",
      displayOrder: 2,
    },
    {
      id: "comp-db",
      slug: "primary-database",
      name: "Primary Database",
      groupName: "Core Platform",
      description: "Replicated transactional storage cluster.",
      status: "operational",
      displayOrder: 3,
    },
    {
      id: "comp-webhooks",
      slug: "webhooks",
      name: "Webhook Delivery",
      groupName: "Delivery & Edge",
      description: "Outbound signed event dispatcher and retry queue.",
      status: "operational",
      displayOrder: 4,
    },
    {
      id: "comp-cdn",
      slug: "edge-cdn",
      name: "Edge CDN",
      groupName: "Delivery & Edge",
      description: "Global TLS termination and static asset caching.",
      status: "operational",
      displayOrder: 5,
    },
    {
      id: "comp-email",
      slug: "email-notifications",
      name: "Email Notifications",
      groupName: "Delivery & Edge",
      description: "Transactional email alerts and incident broadcasts.",
      status: "operational",
      displayOrder: 6,
    },
  ];

  for (const item of items) {
    await db
      .insert(components)
      .values({ ...item, updatedAt: now })
      .onConflictDoNothing({ target: components.id });
  }

  for (const item of items) {
    for (let offset = 89; offset >= 0; offset -= 1) {
      const day = formatDay(now - offset * DAY_MS);
      let status: ComponentStatus = "operational";
      let uptimePct = 100;

      if (item.id === "comp-api" && offset === 0) {
        status = "degraded_performance";
        uptimePct = 97.4;
      } else if (item.id === "comp-webhooks" && offset === 14) {
        status = "partial_outage";
        uptimePct = 96.2;
      } else if (item.id === "comp-cdn" && offset === 31) {
        status = "maintenance";
        uptimePct = 99.6;
      } else if (item.id === "comp-email" && offset === 47) {
        status = "degraded_performance";
        uptimePct = 98.8;
      }

      await db
        .insert(dailyUptime)
        .values({
          id: `uptime-${item.id}-${day}`,
          componentId: item.id,
          day,
          status,
          uptimePct,
        })
        .onConflictDoNothing({
          target: [dailyUptime.componentId, dailyUptime.day],
        });
    }
  }
}

async function seedIncidentsAndPostmortem(
  db: DbExecutor,
  adminId: string,
  now: number
) {
  await db
    .insert(incidents)
    .values([
      {
        id: "inc-api-latency",
        title: "Elevated API Latency in US-East",
        status: "monitoring",
        severity: "minor",
        impactSummary:
          "Requests routed through US-East experienced p95 latency spikes above 1.2s while autoscaling caught up.",
        createdById: adminId,
        createdAt: now - 90 * 60 * 1000,
        updatedAt: now - 15 * 60 * 1000,
        resolvedAt: null,
      },
      {
        id: "inc-webhook-delay",
        title: "Delayed Webhook Deliveries",
        status: "resolved",
        severity: "major",
        impactSummary:
          "Outbound webhook queue fell 22 minutes behind following a consumer deploy regression.",
        createdById: adminId,
        createdAt: now - 14 * DAY_MS,
        updatedAt: now - 14 * DAY_MS + 75 * 60 * 1000,
        resolvedAt: now - 14 * DAY_MS + 75 * 60 * 1000,
      },
      {
        id: "inc-edge-maintenance",
        title: "Scheduled Edge TLS Rotation",
        status: "resolved",
        severity: "maintenance",
        impactSummary:
          "Routine intermediate certificate rotation across European edge PoPs with brief connection resets.",
        createdById: adminId,
        createdAt: now - 31 * DAY_MS,
        updatedAt: now - 31 * DAY_MS + 40 * 60 * 1000,
        resolvedAt: now - 31 * DAY_MS + 40 * 60 * 1000,
      },
    ])
    .onConflictDoNothing({ target: incidents.id });

  await db
    .insert(incidentComponents)
    .values([
      { incidentId: "inc-api-latency", componentId: "comp-api" },
      { incidentId: "inc-webhook-delay", componentId: "comp-webhooks" },
      { incidentId: "inc-edge-maintenance", componentId: "comp-cdn" },
    ])
    .onConflictDoNothing();

  await db
    .insert(incidentUpdates)
    .values([
      {
        id: "upd-api-1",
        incidentId: "inc-api-latency",
        status: "investigating",
        message:
          "We are investigating elevated response times on the Public API in US-East.",
        createdById: adminId,
        createdAt: now - 90 * 60 * 1000,
      },
      {
        id: "upd-api-2",
        incidentId: "inc-api-latency",
        status: "identified",
        message:
          "Identified a saturated connection pool on two regional gateway nodes; provisioning additional capacity.",
        createdById: adminId,
        createdAt: now - 55 * 60 * 1000,
      },
      {
        id: "upd-api-3",
        incidentId: "inc-api-latency",
        status: "monitoring",
        message:
          "Additional gateway instances are online and p95 latency has returned below 220ms. Monitoring closely.",
        createdById: adminId,
        createdAt: now - 15 * 60 * 1000,
      },
      {
        id: "upd-webhook-1",
        incidentId: "inc-webhook-delay",
        status: "investigating",
        message:
          "Alert triggered for webhook queue lag exceeding 10 minutes.",
        createdById: adminId,
        createdAt: now - 14 * DAY_MS,
      },
      {
        id: "upd-webhook-2",
        incidentId: "inc-webhook-delay",
        status: "resolved",
        message:
          "Rolled back worker batching change and drained the entire backlog without dropped events.",
        createdById: adminId,
        createdAt: now - 14 * DAY_MS + 75 * 60 * 1000,
      },
      {
        id: "upd-edge-1",
        incidentId: "inc-edge-maintenance",
        status: "resolved",
        message:
          "TLS certificate rotation completed cleanly across all European edge locations.",
        createdById: adminId,
        createdAt: now - 31 * DAY_MS + 40 * 60 * 1000,
      },
    ])
    .onConflictDoNothing({ target: incidentUpdates.id });

  await db
    .insert(postmortems)
    .values({
      id: "pm-webhook-delay",
      slug: "delayed-webhook-deliveries",
      incidentId: "inc-webhook-delay",
      title: "Postmortem: Delayed Webhook Deliveries",
      summary:
        "A worker batch-size configuration bug reduced outbound throughput by 70% for 75 minutes. No webhook events were lost.",
      rootCause:
        "A release changed the default batch concurrency flag from 16 to 1 when the new env variable was omitted, causing single-threaded delivery against a high-volume queue.",
      impactDetails:
        "Approximately 18% of customers received webhook callbacks 10 to 22 minutes late. Delivery order and HMAC signatures remained valid throughout.",
      actionItemsJson: JSON.stringify([
        {
          title: "Fail startup when worker concurrency env config is unset",
          owner: "Delivery Team",
          status: "done",
        },
        {
          title: "Add synthetic queue-lag canary check to deploy pipeline",
          owner: "SRE",
          status: "in_progress",
        },
        {
          title: "Alert earlier at 3-minute p95 delivery lag threshold",
          owner: "Observability",
          status: "open",
        },
      ]),
      published: true,
      publishedAt: now - 13 * DAY_MS,
      updatedAt: now - 13 * DAY_MS,
    })
    .onConflictDoNothing({ target: postmortems.id });

  await db
    .insert(auditLogs)
    .values([
      {
        id: "audit-seed-1",
        actorId: adminId,
        actorEmail: "admin@status.local",
        action: "postmortem.published",
        targetType: "postmortem",
        targetId: "pm-webhook-delay",
        detailsJson: JSON.stringify({ slug: "delayed-webhook-deliveries" }),
        createdAt: now - 13 * DAY_MS,
      },
      {
        id: "audit-seed-2",
        actorId: adminId,
        actorEmail: "admin@status.local",
        action: "incident.updated",
        targetType: "incident",
        targetId: "inc-api-latency",
        detailsJson: JSON.stringify({ status: "monitoring" }),
        createdAt: now - 15 * 60 * 1000,
      },
    ])
    .onConflictDoNothing({ target: auditLogs.id });
}

/**
 * The demo accounts have publicly known passwords, so they are not added to
 * anything that looks like a real deployment without an explicit request.
 */
async function assertDemoAccountsWanted(db: DbExecutor): Promise<void> {
  if (process.env.ALLOW_DEMO_SEED === "true") {
    return;
  }
  const hint =
    "The demo accounts have publicly known passwords. " +
    "Set ALLOW_DEMO_SEED=true to add the demo data anyway.";
  if (process.env.NODE_ENV === "production") {
    throw new Error(`Refusing to seed demo data in production. ${hint}`);
  }
  const demoEmails = DEMO_ACCOUNTS.map((account) => account.email);
  const realUsers = await db
    .select({ id: users.id })
    .from(users)
    .where(notInArray(users.email, demoEmails))
    .limit(1);
  if (realUsers.length > 0) {
    throw new Error(
      `Refusing to seed demo data: the database has accounts of its own. ${hint}`
    );
  }
}

export async function runSeed(): Promise<void> {
  const now = Date.now();
  const accounts: SeedAccount[] = [];
  for (const { password, ...account } of DEMO_ACCOUNTS) {
    accounts.push({ ...account, passwordHash: await hashPassword(password) });
  }
  await withTransaction(async (tx) => {
    await assertDemoAccountsWanted(tx);
    const { adminId } = await seedUsers(tx, accounts, now);
    await seedComponents(tx, now);
    await seedIncidentsAndPostmortem(tx, adminId, now);
  });
}

const isDirectRun =
  process.argv[1]?.endsWith("seed.ts") ||
  process.argv[1]?.endsWith("seed.js");

if (isDirectRun) {
  // The same .env files as the server.
  loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");
  runSeed()
    .then(() => {
      console.log("Seed completed successfully.");
      console.log(
        `Demo accounts with publicly known passwords: ${DEMO_ACCOUNTS.map((a) => a.email).join(", ")}`
      );
      process.exit(0);
    })
    .catch((err) => {
      console.error("Seed failed:", err instanceof Error ? err.message : err);
      process.exit(1);
    });
}
