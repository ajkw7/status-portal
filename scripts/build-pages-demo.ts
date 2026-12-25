import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  computeOverallStatus,
  escapeXml,
  formatStatusLabel,
  statusForSeverity,
  type ActionItem,
  type ComponentStatus,
  type IncidentSeverity,
  type IncidentStatus,
} from "../src/lib/domain";
import { DAY_MS, formatDay, UPTIME_DAYS } from "../src/lib/uptime";

const DEMO_BASE_URL = "https://ajkw7.github.io/status-portal";
const OUT_DIR = path.resolve(process.cwd(), "dist-demo");

interface DemoUptimeDay {
  day: string;
  status: ComponentStatus;
  uptimePct: number;
}

interface DemoComponent {
  id: string;
  slug: string;
  name: string;
  groupName: string;
  description: string;
  status: ComponentStatus;
  displayOrder: number;
  updatedAt: number;
  uptime90dPct: number;
  uptimeDays: DemoUptimeDay[];
}

interface DemoIncidentUpdate {
  id: string;
  incidentId: string;
  status: IncidentStatus;
  message: string;
  createdByEmail: string;
  createdAt: number;
}

interface DemoPostmortem {
  id: string;
  slug: string;
  incidentId: string;
  title: string;
  summary: string;
  rootCause: string;
  impactDetails: string;
  actionItems: ActionItem[];
  published: boolean;
  publishedAt: number;
  updatedAt: number;
}

interface DemoIncident {
  id: string;
  title: string;
  status: IncidentStatus;
  severity: IncidentSeverity;
  impactSummary: string;
  affectedComponentIds: string[];
  createdAt: number;
  updatedAt: number;
  resolvedAt: number | null;
  updates: DemoIncidentUpdate[];
}

interface DemoAuditEntry {
  id: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  details: Record<string, unknown>;
  createdAt: number;
}

interface DemoState {
  generatedAt: number;
  components: DemoComponent[];
  incidents: DemoIncident[];
  postmortems: DemoPostmortem[];
  auditLogs: DemoAuditEntry[];
}

function round2(value: number): number {
  return Number(value.toFixed(2));
}

function buildSeededUptime(
  componentId: string,
  now: number
): { days: DemoUptimeDay[]; uptime90dPct: number } {
  const days: DemoUptimeDay[] = [];
  let sum = 0;

  for (let offset = UPTIME_DAYS - 1; offset >= 0; offset -= 1) {
    const day = formatDay(now - offset * DAY_MS);
    let status: ComponentStatus = "operational";
    let uptimePct = 100;

    if (componentId === "comp-api" && offset === 0) {
      status = "degraded_performance";
      uptimePct = 97.4;
    } else if (componentId === "comp-webhooks" && offset === 14) {
      status = "partial_outage";
      uptimePct = 96.2;
    } else if (componentId === "comp-cdn" && offset === 31) {
      status = "maintenance";
      uptimePct = 99.6;
    } else if (componentId === "comp-email" && offset === 47) {
      status = "degraded_performance";
      uptimePct = 98.8;
    }

    sum += uptimePct;
    days.push({ day, status, uptimePct });
  }

  return { days, uptime90dPct: round2(sum / days.length) };
}

function buildSeededComponents(now: number): DemoComponent[] {
  const base: {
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

  return base.map((item) => {
    const uptime = buildSeededUptime(item.id, now);
    return {
      ...item,
      updatedAt: now,
      uptime90dPct: uptime.uptime90dPct,
      uptimeDays: uptime.days,
    };
  });
}

function buildSeededIncidents(now: number): DemoIncident[] {
  return [
    {
      id: "inc-api-latency",
      title: "Elevated API Latency in US-East",
      status: "monitoring",
      severity: "minor",
      impactSummary:
        "Requests routed through US-East experienced p95 latency spikes above 1.2s while autoscaling caught up.",
      affectedComponentIds: ["comp-api"],
      createdAt: now - 90 * 60 * 1000,
      updatedAt: now - 15 * 60 * 1000,
      resolvedAt: null,
      updates: [
        {
          id: "upd-api-1",
          incidentId: "inc-api-latency",
          status: "investigating",
          message:
            "We are investigating elevated response times on the Public API in US-East.",
          createdByEmail: "admin@status.local",
          createdAt: now - 90 * 60 * 1000,
        },
        {
          id: "upd-api-2",
          incidentId: "inc-api-latency",
          status: "identified",
          message:
            "Identified a saturated connection pool on two regional gateway nodes; provisioning additional capacity.",
          createdByEmail: "admin@status.local",
          createdAt: now - 55 * 60 * 1000,
        },
        {
          id: "upd-api-3",
          incidentId: "inc-api-latency",
          status: "monitoring",
          message:
            "Additional gateway instances are online and p95 latency has returned below 220ms. Monitoring closely.",
          createdByEmail: "admin@status.local",
          createdAt: now - 15 * 60 * 1000,
        },
      ],
    },
    {
      id: "inc-webhook-delay",
      title: "Delayed Webhook Deliveries",
      status: "resolved",
      severity: "major",
      impactSummary:
        "Outbound webhook queue fell 22 minutes behind following a consumer deploy regression.",
      affectedComponentIds: ["comp-webhooks"],
      createdAt: now - 14 * DAY_MS,
      updatedAt: now - 14 * DAY_MS + 75 * 60 * 1000,
      resolvedAt: now - 14 * DAY_MS + 75 * 60 * 1000,
      updates: [
        {
          id: "upd-webhook-1",
          incidentId: "inc-webhook-delay",
          status: "investigating",
          message: "Alert triggered for webhook queue lag exceeding 10 minutes.",
          createdByEmail: "admin@status.local",
          createdAt: now - 14 * DAY_MS,
        },
        {
          id: "upd-webhook-2",
          incidentId: "inc-webhook-delay",
          status: "resolved",
          message:
            "Rolled back worker batching change and drained the entire backlog without dropped events.",
          createdByEmail: "admin@status.local",
          createdAt: now - 14 * DAY_MS + 75 * 60 * 1000,
        },
      ],
    },
    {
      id: "inc-edge-maintenance",
      title: "Scheduled Edge TLS Rotation",
      status: "resolved",
      severity: "maintenance",
      impactSummary:
        "Routine intermediate certificate rotation across European edge PoPs with brief connection resets.",
      affectedComponentIds: ["comp-cdn"],
      createdAt: now - 31 * DAY_MS,
      updatedAt: now - 31 * DAY_MS + 40 * 60 * 1000,
      resolvedAt: now - 31 * DAY_MS + 40 * 60 * 1000,
      updates: [
        {
          id: "upd-edge-1",
          incidentId: "inc-edge-maintenance",
          status: "resolved",
          message:
            "TLS certificate rotation completed cleanly across all European edge locations.",
          createdByEmail: "admin@status.local",
          createdAt: now - 31 * DAY_MS + 40 * 60 * 1000,
        },
      ],
    },
  ];
}

function buildSeededState(now: number): DemoState {
  return {
    generatedAt: now,
    components: buildSeededComponents(now),
    incidents: buildSeededIncidents(now),
    postmortems: [
      {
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
        actionItems: [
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
        ],
        published: true,
        publishedAt: now - 13 * DAY_MS,
        updatedAt: now - 13 * DAY_MS,
      },
    ],
    auditLogs: [
      {
        id: "audit-seed-2",
        actorEmail: "admin@status.local",
        action: "incident.updated",
        targetType: "incident",
        targetId: "inc-api-latency",
        details: { status: "monitoring" },
        createdAt: now - 15 * 60 * 1000,
      },
      {
        id: "audit-seed-1",
        actorEmail: "admin@status.local",
        action: "postmortem.published",
        targetType: "postmortem",
        targetId: "pm-webhook-delay",
        details: { slug: "delayed-webhook-deliveries" },
        createdAt: now - 13 * DAY_MS,
      },
    ],
  };
}

function buildStatusJson(state: DemoState) {
  const activeIncidents = state.incidents.filter((i) => i.status !== "resolved");
  const recentResolved = state.incidents.filter((i) => i.status === "resolved");
  const overallStatus = computeOverallStatus([
    ...state.components.map((c) => c.status),
    ...activeIncidents.map((i) => statusForSeverity(i.severity)),
  ]);

  const postmortemByIncident = new Map(
    state.postmortems.map((pm) => [pm.incidentId, pm])
  );

  const decorateIncident = (inc: DemoIncident) => {
    const pm = postmortemByIncident.get(inc.id);
    const sortedUpdates = [...inc.updates].sort(
      (a, b) => b.createdAt - a.createdAt
    );
    return {
      id: inc.id,
      title: inc.title,
      status: inc.status,
      severity: inc.severity,
      impactSummary: inc.impactSummary,
      affectedComponentIds: inc.affectedComponentIds,
      createdAt: inc.createdAt,
      updatedAt: inc.updatedAt,
      resolvedAt: inc.resolvedAt,
      latestUpdate: sortedUpdates[0] ?? null,
      postmortem: pm
        ? { id: pm.id, slug: pm.slug, title: pm.title, published: pm.published }
        : null,
    };
  };

  return {
    overallStatus,
    generatedAt: state.generatedAt,
    components: state.components,
    activeIncidents: activeIncidents.map(decorateIncident),
    recentResolved: recentResolved.map(decorateIncident),
    publishedPostmortems: state.postmortems.filter((pm) => pm.published),
  };
}

function buildRssXml(state: DemoState): string {
  const items: {
    guid: string;
    title: string;
    link: string;
    publishedAt: number;
    description: string;
  }[] = [];

  for (const inc of state.incidents) {
    for (const upd of inc.updates) {
      items.push({
        guid: `urn:status-portal:incident-update:${upd.id}`,
        title: `[${formatStatusLabel(upd.status)}] ${inc.title}`,
        link: `${DEMO_BASE_URL}/#incident-${encodeURIComponent(inc.id)}`,
        publishedAt: upd.createdAt,
        description: upd.message,
      });
    }
  }

  for (const pm of state.postmortems) {
    if (!pm.published) continue;
    items.push({
      guid: `urn:status-portal:postmortem:${pm.id}`,
      title: pm.title,
      link: `${DEMO_BASE_URL}/#postmortem-${encodeURIComponent(pm.slug)}`,
      publishedAt: pm.publishedAt,
      description: pm.summary,
    });
  }

  items.sort((a, b) => b.publishedAt - a.publishedAt);

  const renderedItems = items
    .map(
      (item) => `<item>
      <title>${escapeXml(item.title)}</title>
      <link>${escapeXml(item.link)}</link>
      <guid isPermaLink="false">${escapeXml(item.guid)}</guid>
      <pubDate>${escapeXml(new Date(item.publishedAt).toUTCString())}</pubDate>
      <description>${escapeXml(item.description)}</description>
    </item>`
    )
    .join("\n    ");

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Status Portal Updates</title>
    <link>${escapeXml(DEMO_BASE_URL)}</link>
    <description>Live service status, incident updates, and published postmortems.</description>
    <lastBuildDate>${escapeXml(new Date(state.generatedAt).toUTCString())}</lastBuildDate>
    ${renderedItems}
  </channel>
</rss>
`;
}

function buildDemoCss(): string {
  return `
*,*::before,*::after{box-sizing:border-box}
:root{color-scheme:light;--ink:#1c1b19;--text:#45433e;--muted:#6b6861;--line:#dcdad4;--line-strong:#1c1b19;--fill:#f4f3f0;--ok:#4b8a5f;--ok-text:#33694a;--warn:#d59b22;--warn-text:#855a00;--bad:#d0692c;--bad-text:#9c4511;--down:#bd3b33;--down-text:#9c2c25;--info:#5b86ad;--info-text:#3b6488}
body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;font-size:.9375rem;line-height:1.5;background:#fff;color:var(--ink)}
a{color:inherit;text-underline-offset:2px}
button,input,select,textarea{font:inherit;color:inherit}
:focus-visible{outline:2px solid var(--info);outline-offset:2px}
h1,h2,h3,p{margin:0}
.mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.8125rem}
.container{max-width:46rem;margin:0 auto;padding:0 1.25rem}
.header-inner{display:flex;align-items:baseline;justify-content:space-between;gap:.5rem 1.5rem;flex-wrap:wrap;padding-top:1.25rem}
.brand-title{font-weight:600}
.nav{display:flex;gap:1.25rem;font-size:.875rem}
.tab-btn,.subtab-btn{border:0;border-bottom:2px solid transparent;background:none;padding:.25rem 0;color:var(--muted);cursor:pointer}
.tab-btn:hover,.subtab-btn:hover{color:var(--ink)}
.tab-btn.active,.subtab-btn.active{color:var(--ink);border-bottom-color:var(--ink)}
.demo-note{padding-top:.5rem;font-size:.8125rem;color:var(--muted)}
.main{padding-top:3rem;padding-bottom:4rem;display:flex;flex-direction:column;gap:3rem}
.main>*{min-width:0}
.banner{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:1rem}
.banner h1{font-size:1.75rem;line-height:1.2;font-weight:600;letter-spacing:-.015em;text-wrap:balance}
.banner h1::before{content:"";display:inline-block;width:.75rem;height:.75rem;margin-right:.625rem;border-radius:50%;background:var(--ok);vertical-align:.06em}
.banner.degraded_performance h1::before{background:var(--warn)}
.banner.partial_outage h1::before{background:var(--bad)}
.banner.major_outage h1::before{background:var(--down)}
.banner.maintenance h1::before{background:var(--info)}
.banner p{margin-top:.375rem;font-size:.875rem;color:var(--muted)}
.section-heading{margin-bottom:.75rem;font-size:1.0625rem;font-weight:600}
.card{border-top:1px solid var(--line-strong)}
.card-header{padding:.625rem 0;font-weight:600;display:flex;align-items:baseline;justify-content:space-between;gap:.5rem}
.card-body{padding:.75rem 0}
.incident-card{border-left:3px solid var(--warn);padding-left:1rem}
.incident-card.major{border-color:var(--bad)}
.incident-card.critical{border-color:var(--down)}
.incident-card.maintenance{border-color:var(--info)}
.link-btn{background:none;border:0;padding:0;text-align:left;cursor:pointer;font-weight:600}
.link-btn:hover,.text-link:hover{text-decoration:underline;text-underline-offset:2px}
.list-desc{margin-top:.25rem;color:var(--text)}
.latest-box{margin-top:.75rem;color:var(--text)}
.latest-box strong{color:var(--ink);font-weight:600}
.comp-row,.list-item{padding:1rem 0;border-top:1px solid var(--line)}
.card>.comp-row:first-child,.card>.list-item:first-child{border-top:0}
.comp-top{display:flex;align-items:baseline;justify-content:space-between;gap:1rem}
.comp-name{font-weight:600}
.comp-desc{font-size:.8125rem;color:var(--muted)}
.uptime-wrap{margin-top:.625rem}
.uptime-bars{display:flex;gap:1px;height:1.5rem}
.uptime-bar{flex:1;min-width:0;border:0;padding:0;background:var(--ok)}
.uptime-bar:hover{opacity:.65}
.uptime-bar.degraded_performance{background:var(--warn)}
.uptime-bar.partial_outage{background:var(--bad)}
.uptime-bar.major_outage{background:var(--down)}
.uptime-bar.maintenance{background:var(--info)}
.uptime-meta{display:flex;justify-content:space-between;margin-top:.25rem;font-size:.8125rem;color:var(--muted);font-variant-numeric:tabular-nums}
.list-meta{margin-top:.375rem;display:flex;flex-wrap:wrap;gap:.25rem 1rem;font-size:.8125rem;color:var(--muted)}
.text-link{background:none;border:0;padding:0;color:var(--info-text);cursor:pointer}
.badge{font-size:.8125rem;white-space:nowrap;color:var(--muted)}
.badge.operational,.badge.resolved,.badge.done{color:var(--ok-text)}
.badge.degraded_performance,.badge.minor,.badge.identified{color:var(--warn-text)}
.badge.partial_outage,.badge.major{color:var(--bad-text)}
.badge.major_outage,.badge.critical,.badge.investigating{color:var(--down-text)}
.badge.maintenance,.badge.monitoring,.badge.in_progress{color:var(--info-text)}
.badge+.badge::before{content:"/";margin-right:.5rem;color:var(--line)}
.btn{border:1px solid var(--muted);border-radius:3px;background:#fff;font-size:.875rem;padding:.375rem .75rem;cursor:pointer;white-space:nowrap}
.btn:hover{background:var(--fill)}
.btn-primary{background:var(--ink);border-color:var(--ink);color:#fff}
.btn-primary:hover{background:var(--text)}
.select,.input,.textarea{border:1px solid #a5a29a;border-radius:3px;background:#fff;font-size:.875rem;padding:.375rem .5rem}
.input,.textarea{width:100%}
.textarea{resize:vertical;min-height:4rem}
.form-grid{display:grid;gap:.75rem}
@media(min-width:640px){.form-grid-2{grid-template-columns:2fr 1fr}}
.label{display:block;font-size:.875rem;font-weight:600;margin-bottom:.25rem}
.check-list{display:flex;flex-wrap:wrap;gap:.25rem 1.25rem}
.check-chip{display:inline-flex;align-items:center;gap:.375rem;font-size:.875rem;cursor:pointer}
.admin-subnav{display:flex;flex-wrap:wrap;gap:1.25rem;font-size:.875rem;margin-bottom:-1.5rem}
.table-wrap{overflow-x:auto}
table{width:100%;border-collapse:collapse;font-size:.875rem}
th,td{padding:.5rem 1rem .5rem 0;text-align:left;border-bottom:1px solid var(--line);vertical-align:top}
th{font-weight:600;white-space:nowrap}
.stack{display:flex;flex-direction:column;gap:1rem}
.row{display:flex;flex-wrap:wrap;align-items:baseline;gap:.5rem}
.justify-between{justify-content:space-between}
.muted{color:var(--muted);font-size:.8125rem;font-weight:400}
.tooltip{position:fixed;z-index:80;pointer-events:none;max-width:calc(100vw - 1rem);background:var(--ink);color:#fff;font-size:.8125rem;padding:.25rem .5rem;border-radius:2px;opacity:0;transform:translate(-50%,-120%)}
.tooltip.visible{opacity:1}
.modal-backdrop{position:fixed;inset:0;z-index:100;background:rgba(28,27,25,.45);display:flex;align-items:flex-start;justify-content:center;padding:2.5rem 1rem;overflow-y:auto}
.modal{width:100%;max-width:42rem;background:#fff;border-radius:4px;padding:1.5rem}
.modal-head{display:flex;align-items:flex-start;justify-content:space-between;gap:1rem}
.modal-body{margin-top:1.25rem;display:flex;flex-direction:column;gap:1.25rem}
.timeline-item{padding:.75rem 0;border-top:1px solid var(--line)}
.toast{position:fixed;right:1rem;bottom:1rem;z-index:120;background:var(--ink);color:#fff;font-size:.875rem;padding:.5rem .875rem;border-radius:3px;opacity:0;transition:opacity .15s;pointer-events:none}
.toast.visible{opacity:1}
.footer{border-top:1px solid var(--line);margin-top:0;padding:1.25rem 0 2rem;font-size:.8125rem;color:var(--muted)}
`.trim();
}

function buildDemoClientScript(): string {
  return `
(function () {
  const STORAGE_KEY = "status_portal_demo_state_v1";
  const DAY_MS = 24 * 60 * 60 * 1000;
  const INITIAL_STATE = window.__STATUS_PORTAL_SEED__;

  const STATUS_PRIORITY = {
    operational: 0,
    maintenance: 1,
    degraded_performance: 2,
    partial_outage: 3,
    major_outage: 4,
  };

  const SEVERITY_STATUS = {
    minor: "degraded_performance",
    major: "partial_outage",
    critical: "major_outage",
    maintenance: "maintenance",
  };

  const LABELS = {
    operational: "Operational",
    degraded_performance: "Slow",
    partial_outage: "Partial outage",
    major_outage: "Major outage",
    maintenance: "Maintenance",
    investigating: "Investigating",
    identified: "Identified",
    monitoring: "Monitoring",
    resolved: "Resolved",
    minor: "Minor",
    major: "Major",
    critical: "Critical",
    open: "Open",
    in_progress: "In progress",
    done: "Done",
  };

  const HEADLINES = {
    operational: "All systems operational",
    degraded_performance: "Some systems are slow",
    partial_outage: "Some systems are down",
    major_outage: "Major outage",
    maintenance: "Maintenance in progress",
  };

  const COMPONENT_STATUSES = [
    "operational",
    "degraded_performance",
    "partial_outage",
    "major_outage",
    "maintenance",
  ];

  let state = loadState();
  let activeTab = "public";
  let adminSection = "components";
  let modal = null;
  let toastTimer = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.components) && Array.isArray(parsed.incidents)) {
          return parsed;
        }
      }
    } catch (_err) {
      // ignore storage errors
    }
    return freshState();
  }

  // The sample data is as old as the last build. Move it so that it always ends today.
  function freshState() {
    const shift = Date.now() - INITIAL_STATE.generatedAt;
    const dayShift = Math.floor(Date.now() / DAY_MS) - Math.floor(INITIAL_STATE.generatedAt / DAY_MS);
    return JSON.parse(JSON.stringify(INITIAL_STATE), (key, val) => {
      if (typeof val === "number" && (key === "generatedAt" || key.endsWith("At"))) return val + shift;
      if (key === "day" && typeof val === "string") {
        return new Date(Date.parse(val) + dayShift * DAY_MS).toISOString().slice(0, 10);
      }
      return val;
    });
  }

  function saveState() {
    state.generatedAt = Date.now();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_err) {
      // ignore storage errors
    }
  }

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fmtLabel(val) {
    return LABELS[val] || String(val || "").replace(/_/g, " ");
  }

  function fmtUtc(ms) {
    const d = new Date(ms);
    const day = d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
    return day + ", " + d.toISOString().slice(11, 16) + " UTC";
  }

  function badgeHtml(value) {
    const safe = esc(value);
    return '<span class="badge ' + safe + '">' + esc(fmtLabel(value)) + '</span>';
  }

  function computeOverall() {
    const activeIncidents = state.incidents.filter((i) => i.status !== "resolved");
    const list = state.components
      .map((c) => c.status)
      .concat(activeIncidents.map((i) => SEVERITY_STATUS[i.severity] || "operational"));
    let worst = "operational";
    for (let i = 0; i < list.length; i += 1) {
      const s = list[i];
      if ((STATUS_PRIORITY[s] || 0) > (STATUS_PRIORITY[worst] || 0)) {
        worst = s;
      }
    }
    return worst;
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("visible"), 2600);
  }

  function addAudit(action, targetType, targetId, details) {
    state.auditLogs.unshift({
      id: "audit-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
      actorEmail: "admin@status.local (demo)",
      action,
      targetType,
      targetId,
      details,
      createdAt: Date.now(),
    });
  }

  function groupComponents(items) {
    const map = new Map();
    items.forEach((item) => {
      if (!map.has(item.groupName)) map.set(item.groupName, []);
      map.get(item.groupName).push(item);
    });
    return Array.from(map.entries());
  }

  function renderPublicView() {
    const overall = computeOverall();
    const active = state.incidents
      .filter((i) => i.status !== "resolved")
      .sort((a, b) => b.updatedAt - a.updatedAt);
    const resolved = state.incidents
      .filter((i) => i.status === "resolved")
      .sort((a, b) => (b.resolvedAt || b.updatedAt) - (a.resolvedAt || a.updatedAt));
    const pmByInc = new Map(state.postmortems.map((p) => [p.incidentId, p]));
    const groups = groupComponents(state.components);

    let html = "";
    html +=
      '<section class="banner ' + esc(overall) + '" aria-label="Overall system status">' +
        '<div><h1>' + esc(HEADLINES[overall] || HEADLINES.operational) + '</h1>' +
        '<p>Updated ' + esc(fmtUtc(state.generatedAt)) + '</p></div>' +
      '</section>';

    if (active.length > 0) {
      html += '<section><h2 class="section-heading">Happening now</h2><div class="stack" style="gap:1.5rem">';
      active.forEach((inc) => {
        const latest = inc.updates.slice().sort((a, b) => b.createdAt - a.createdAt)[0];
        html +=
          '<article class="incident-card ' + esc(inc.severity) + '">' +
            '<div class="row justify-between">' +
              '<button class="link-btn" data-open-incident="' + esc(inc.id) + '">' + esc(inc.title) + '</button>' +
              '<div class="row">' + badgeHtml(inc.severity) + badgeHtml(inc.status) + '</div>' +
            '</div>' +
            '<p class="list-desc">' + esc(inc.impactSummary) + '</p>' +
            (latest
              ? '<p class="latest-box"><strong>Latest, ' + esc(fmtUtc(latest.createdAt)) + '.</strong> ' + esc(latest.message) + '</p>'
              : "") +
          '</article>';
      });
      html += '</div></section>';
    }

    html += '<section><h2 class="section-heading">Uptime, last 90 days</h2><div class="stack" style="gap:2rem">';
    groups.forEach(([groupName, items]) => {
      html += '<div class="card"><div class="card-header"><span>' + esc(groupName) + '</span></div>';
      items.forEach((comp) => {
        const bars = comp.uptimeDays
          .map((d) => {
            const label = d.day + ": " + fmtLabel(d.status) + " (" + Number(d.uptimePct).toFixed(2) + "%)";
            return '<button type="button" class="uptime-bar ' + esc(d.status) + '" data-tip="' + esc(label) + '" title="' + esc(label) + '" aria-label="' + esc(label) + '"></button>';
          })
          .join("");
        html +=
          '<div class="comp-row">' +
            '<div class="comp-top">' +
              '<div><p class="comp-name">' + esc(comp.name) + '</p><p class="comp-desc">' + esc(comp.description) + '</p></div>' +
              badgeHtml(comp.status) +
            '</div>' +
            '<div class="uptime-wrap">' +
              '<div class="uptime-bars">' + bars + '</div>' +
              '<div class="uptime-meta"><span>' + Number(comp.uptime90dPct).toFixed(2) + '%</span><span>Today</span></div>' +
            '</div>' +
          '</div>';
      });
      html += '</div>';
    });
    html += '</div></section>';

    html += '<section class="stack" style="gap:3rem">';
    html += '<div><h2 class="section-heading">Past incidents</h2><div class="card">';
    if (resolved.length === 0) {
      html += '<div class="card-body muted">No resolved incidents recorded yet.</div>';
    } else {
      resolved.forEach((inc) => {
        const pm = pmByInc.get(inc.id);
        html +=
          '<div class="list-item">' +
            '<div class="row justify-between">' +
              '<button class="link-btn" data-open-incident="' + esc(inc.id) + '">' + esc(inc.title) + '</button>' +
              badgeHtml(inc.severity) +
            '</div>' +
            '<p class="list-desc">' + esc(inc.impactSummary) + '</p>' +
            '<div class="list-meta">' +
              '<span>' + esc(fmtUtc(inc.resolvedAt || inc.updatedAt)) + '</span>' +
              (pm && pm.published
                ? '<button class="text-link" data-open-pm="' + esc(pm.slug) + '">Read the postmortem</button>'
                : "") +
            '</div>' +
          '</div>';
      });
    }
    html += '</div></div>';

    const publishedPms = state.postmortems.filter((p) => p.published);
    html += '<div><h2 class="section-heading">Postmortems</h2><div class="card">';
    if (publishedPms.length === 0) {
      html += '<div class="card-body muted">No postmortems published yet.</div>';
    } else {
      publishedPms.forEach((pm) => {
        html +=
          '<div class="list-item">' +
            '<button class="link-btn" data-open-pm="' + esc(pm.slug) + '">' + esc(pm.title) + '</button>' +
            '<p class="list-desc">' + esc(pm.summary) + '</p>' +
            '<div class="list-meta"><span>Published ' + esc(fmtUtc(pm.publishedAt)) + '</span></div>' +
          '</div>';
      });
    }
    html += '</div></div></section>';

    return html;
  }

  function renderAdminView() {
    const overall = computeOverall();
    let html =
      '<section class="banner ' + esc(overall) + '">' +
        '<div><h1>' + esc(HEADLINES[overall] || HEADLINES.operational) + '</h1>' +
        '<p>This is the headline visitors see. It follows the changes you make below.</p></div>' +
        '<button class="btn" id="reset-demo-btn">Reset demo</button>' +
      '</section>';

    html +=
      '<div class="admin-subnav">' +
        '<button class="subtab-btn ' + (adminSection === "components" ? "active" : "") + '" data-admin-section="components">Components (' + state.components.length + ')</button>' +
        '<button class="subtab-btn ' + (adminSection === "incidents" ? "active" : "") + '" data-admin-section="incidents">Incidents (' + state.incidents.length + ')</button>' +
        '<button class="subtab-btn ' + (adminSection === "audit" ? "active" : "") + '" data-admin-section="audit">Audit log (' + state.auditLogs.length + ')</button>' +
      '</div>';

    if (adminSection === "components") {
      html += '<div class="card"><div class="card-header"><span>Set a status</span></div>';
      state.components.forEach((comp) => {
        const opts = COMPONENT_STATUSES.map(
          (st) => '<option value="' + st + '"' + (comp.status === st ? " selected" : "") + '>' + esc(fmtLabel(st)) + '</option>'
        ).join("");
        html +=
          '<div class="comp-row">' +
            '<div class="row justify-between">' +
              '<div><p class="comp-name">' + esc(comp.name) + ' <span class="muted">&middot; ' + esc(comp.groupName) + '</span></p>' +
              '<p class="comp-desc">' + esc(comp.description) + '</p></div>' +
              '<div class="row">' +
                '<select class="select" aria-label="Status for ' + esc(comp.name) + '" data-comp-select="' + esc(comp.id) + '">' + opts + '</select>' +
              '</div>' +
            '</div>' +
          '</div>';
      });
      html += '</div>';
    } else if (adminSection === "incidents") {
      const checks = state.components
        .map(
          (c) => '<label class="check-chip"><input type="checkbox" name="compIds" value="' + esc(c.id) + '"> ' + esc(c.name) + '</label>'
        )
        .join("");
      html +=
        '<div class="card"><div class="card-header"><span>New incident</span></div><div class="card-body">' +
          '<form id="create-incident-form" class="stack">' +
            '<div class="form-grid form-grid-2">' +
              '<div><label class="label" for="inc-title">Title</label><input class="input" id="inc-title" name="title" required placeholder="e.g. Elevated Checkout Latency"></div>' +
              '<div><label class="label" for="inc-severity">Severity</label><select class="input" id="inc-severity" name="severity">' +
                '<option value="minor">Minor</option><option value="major">Major</option><option value="critical">Critical</option><option value="maintenance">Maintenance</option>' +
              '</select></div>' +
            '</div>' +
            '<div><label class="label" for="inc-summary">Impact</label><textarea class="textarea" id="inc-summary" name="impactSummary" required placeholder="Describe customer impact and scope..."></textarea></div>' +
            '<div><label class="label" for="inc-message">First update</label><input class="input" id="inc-message" name="message" required placeholder="We are investigating elevated latency..."></div>' +
            '<div><span class="label">Affected components</span><div class="check-list">' + checks + '</div></div>' +
            '<div class="row"><button type="submit" class="btn btn-primary">Publish</button></div>' +
          '</form>' +
        '</div></div>';

      html += '<div class="card"><div class="card-header"><span>All incidents</span></div>';
      state.incidents
        .slice()
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .forEach((inc) => {
          html +=
            '<div class="list-item">' +
              '<div class="row justify-between">' +
                '<div>' +
                  '<button class="link-btn" data-open-incident="' + esc(inc.id) + '">' + esc(inc.title) + '</button>' +
                  '<div class="muted">Updated ' + esc(fmtUtc(inc.updatedAt)) + ' &middot; ' + inc.updates.length + ' update(s)</div>' +
                '</div>' +
                '<div class="row">' + badgeHtml(inc.severity) + badgeHtml(inc.status) + '</div>' +
              '</div>' +
              '<form class="row" style="margin-top:.75rem" data-update-incident="' + esc(inc.id) + '">' +
                '<select class="select" name="status">' +
                  '<option value="investigating"' + (inc.status === "investigating" ? " selected" : "") + '>Investigating</option>' +
                  '<option value="identified"' + (inc.status === "identified" ? " selected" : "") + '>Identified</option>' +
                  '<option value="monitoring"' + (inc.status === "monitoring" ? " selected" : "") + '>Monitoring</option>' +
                  '<option value="resolved"' + (inc.status === "resolved" ? " selected" : "") + '>Resolved</option>' +
                '</select>' +
                '<input class="input" style="flex:1;min-width:12rem" name="message" required placeholder="Post a status update...">' +
                '<button type="submit" class="btn btn-primary">Post</button>' +
                (inc.status !== "resolved"
                  ? '<button type="button" class="btn" data-quick-resolve="' + esc(inc.id) + '">Resolve</button>'
                  : "") +
              '</form>' +
            '</div>';
        });
      html += '</div>';
    } else {
      html +=
        '<div class="card">' +
        '<div class="table-wrap"><table><thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target</th><th>Details</th></tr></thead><tbody>';
      state.auditLogs.forEach((entry) => {
        html +=
          '<tr>' +
            '<td class="mono" style="white-space:nowrap;font-size:.75rem">' + esc(fmtUtc(entry.createdAt)) + '</td>' +
            '<td>' + esc(entry.actorEmail) + '</td>' +
            '<td><span class="mono">' + esc(entry.action) + '</span></td>' +
            '<td class="mono" style="font-size:.75rem">' + esc(entry.targetType) + ':' + esc(entry.targetId) + '</td>' +
            '<td class="mono" style="font-size:.75rem;color:var(--muted)">' + esc(JSON.stringify(entry.details)) + '</td>' +
          '</tr>';
      });
      html += '</tbody></table></div></div>';
    }

    return html;
  }

  function renderModal() {
    const root = document.getElementById("modal-root");
    if (!root) return;
    if (!modal) {
      root.innerHTML = "";
      return;
    }

    if (modal.type === "incident") {
      const inc = state.incidents.find((i) => i.id === modal.id);
      if (!inc) {
        root.innerHTML = "";
        return;
      }
      const pm = state.postmortems.find((p) => p.incidentId === inc.id && p.published);
      const affected = inc.affectedComponentIds
        .map((cid) => state.components.find((c) => c.id === cid))
        .filter(Boolean)
        .map((c) => esc(c.name))
        .join(", ");
      const updates = inc.updates
        .slice()
        .sort((a, b) => b.createdAt - a.createdAt)
        .map(
          (u) =>
            '<div class="timeline-item">' +
              '<div class="row" style="margin-bottom:.25rem">' + badgeHtml(u.status) + '<span class="muted">' + esc(fmtUtc(u.createdAt)) + '</span></div>' +
              '<p style="margin:0;font-size:.875rem;color:var(--text)">' + esc(u.message) + '</p>' +
            '</div>'
        )
        .join("");

      root.innerHTML =
        '<div class="modal-backdrop" data-close-backdrop="1">' +
          '<div class="modal" role="dialog" aria-modal="true">' +
            '<div class="modal-head">' +
              '<div>' +
                '<div class="row" style="margin-bottom:.375rem">' + badgeHtml(inc.severity) + badgeHtml(inc.status) + '</div>' +
                '<h2 style="margin:0;font-size:1.125rem">' + esc(inc.title) + '</h2>' +
              '</div>' +
              '<button class="btn" data-close-modal="1">Close</button>' +
            '</div>' +
            '<div class="modal-body">' +
              '<div><div class="label">Impact</div><p style="margin:0;font-size:.875rem;color:var(--text)">' + esc(inc.impactSummary) + '</p></div>' +
              (affected ? '<div><div class="label">Affected components</div><p style="margin:0;font-size:.875rem;color:var(--text)">' + affected + '</p></div>' : "") +
              (pm ? '<div><button class="btn btn-primary" data-open-pm="' + esc(pm.slug) + '">Read the postmortem</button></div>' : "") +
              '<div><div class="label">Updates</div><div class="timeline">' + updates + '</div></div>' +
            '</div>' +
          '</div>' +
        '</div>';
    } else if (modal.type === "postmortem") {
      const pm = state.postmortems.find((p) => p.slug === modal.slug);
      if (!pm) {
        root.innerHTML = "";
        return;
      }
      const actions = pm.actionItems
        .map(
          (item) =>
            '<tr><td>' + esc(item.title) + '</td><td>' + esc(item.owner) + '</td><td>' + badgeHtml(item.status) + '</td></tr>'
        )
        .join("");
      root.innerHTML =
        '<div class="modal-backdrop" data-close-backdrop="1">' +
          '<div class="modal" role="dialog" aria-modal="true">' +
            '<div class="modal-head">' +
              '<div>' +
                '<span class="muted">Published ' + esc(fmtUtc(pm.publishedAt)) + '</span>' +
                '<h2 style="margin:.25rem 0 0;font-size:1.125rem">' + esc(pm.title) + '</h2>' +
              '</div>' +
              '<button class="btn" data-close-modal="1">Close</button>' +
            '</div>' +
            '<div class="modal-body">' +
              '<div><div class="label">Summary</div><p style="margin:0;font-size:.875rem;color:var(--text)">' + esc(pm.summary) + '</p></div>' +
              '<div><div class="label">Root cause</div><p style="margin:0;font-size:.875rem;color:var(--text)">' + esc(pm.rootCause) + '</p></div>' +
              '<div><div class="label">Impact</div><p style="margin:0;font-size:.875rem;color:var(--text)">' + esc(pm.impactDetails) + '</p></div>' +
              '<div><div class="label" style="margin-bottom:.5rem">Follow-up</div>' +
                '<div class="card table-wrap"><table><thead><tr><th>Action</th><th>Owner</th><th>Status</th></tr></thead><tbody>' + actions + '</tbody></table></div>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>';
    }
  }

  function render() {
    document.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-tab") === activeTab);
    });
    const app = document.getElementById("app");
    if (app) {
      app.innerHTML = activeTab === "public" ? renderPublicView() : renderAdminView();
    }
    renderModal();
  }

  document.addEventListener("click", (ev) => {
    const target = ev.target;
    if (!(target instanceof Element)) return;

    const tabBtn = target.closest("[data-tab]");
    if (tabBtn) {
      activeTab = tabBtn.getAttribute("data-tab") || "public";
      render();
      return;
    }

    const secBtn = target.closest("[data-admin-section]");
    if (secBtn) {
      adminSection = secBtn.getAttribute("data-admin-section") || "components";
      render();
      return;
    }

    const openInc = target.closest("[data-open-incident]");
    if (openInc) {
      modal = { type: "incident", id: openInc.getAttribute("data-open-incident") };
      renderModal();
      return;
    }

    const openPm = target.closest("[data-open-pm]");
    if (openPm) {
      modal = { type: "postmortem", slug: openPm.getAttribute("data-open-pm") };
      renderModal();
      return;
    }

    if (target.closest("[data-close-modal]") || target.hasAttribute("data-close-backdrop")) {
      modal = null;
      renderModal();
      return;
    }

    if (target.closest("#reset-demo-btn")) {
      state = freshState();
      saveState();
      showToast("Demo data reset to defaults.");
      render();
      return;
    }

    const quickResolve = target.closest("[data-quick-resolve]");
    if (quickResolve) {
      const id = quickResolve.getAttribute("data-quick-resolve");
      const inc = state.incidents.find((i) => i.id === id);
      if (inc) {
        const now = Date.now();
        inc.status = "resolved";
        inc.updatedAt = now;
        inc.resolvedAt = now;
        inc.updates.push({
          id: "upd-" + now,
          incidentId: inc.id,
          status: "resolved",
          message: "Incident resolved and services have returned to normal.",
          createdByEmail: "admin@status.local (demo)",
          createdAt: now,
        });
        addAudit("incident.resolved", "incident", inc.id, { title: inc.title });
        saveState();
        showToast("Incident marked resolved.");
        render();
      }
    }
  });

  document.addEventListener("change", (ev) => {
    const target = ev.target;
    if (!(target instanceof HTMLSelectElement)) return;
    const compId = target.getAttribute("data-comp-select");
    if (!compId) return;
    const comp = state.components.find((c) => c.id === compId);
    if (!comp) return;
    const prev = comp.status;
    comp.status = target.value;
    comp.updatedAt = Date.now();
    const today = comp.uptimeDays[comp.uptimeDays.length - 1];
    if (today) {
      today.status = comp.status;
      today.uptimePct =
        comp.status === "major_outage" ? 0 : comp.status === "partial_outage" ? 70 : comp.status === "degraded_performance" ? 97.4 : 100;
    }
    addAudit("component.status_changed", "component", comp.id, { from: prev, to: comp.status });
    saveState();
    showToast(comp.name + " set to " + fmtLabel(comp.status) + ".");
    render();
  });

  document.addEventListener("submit", (ev) => {
    const form = ev.target;
    if (!(form instanceof HTMLFormElement)) return;

    if (form.id === "create-incident-form") {
      ev.preventDefault();
      const fd = new FormData(form);
      const now = Date.now();
      const id = "inc-" + now;
      const title = String(fd.get("title") || "").trim();
      const severity = String(fd.get("severity") || "minor");
      const impactSummary = String(fd.get("impactSummary") || "").trim();
      const message = String(fd.get("message") || "").trim();
      const compIds = fd.getAll("compIds").map(String);
      if (!title || !impactSummary || !message) return;

      state.incidents.unshift({
        id,
        title,
        status: "investigating",
        severity,
        impactSummary,
        affectedComponentIds: compIds,
        createdAt: now,
        updatedAt: now,
        resolvedAt: null,
        updates: [
          {
            id: "upd-" + now,
            incidentId: id,
            status: "investigating",
            message,
            createdByEmail: "admin@status.local (demo)",
            createdAt: now,
          },
        ],
      });
      addAudit("incident.created", "incident", id, { severity, affectedComponentIds: compIds });
      saveState();
      showToast("Incident published.");
      render();
      return;
    }

    const updateId = form.getAttribute("data-update-incident");
    if (updateId) {
      ev.preventDefault();
      const inc = state.incidents.find((i) => i.id === updateId);
      if (!inc) return;
      const fd = new FormData(form);
      const status = String(fd.get("status") || inc.status);
      const message = String(fd.get("message") || "").trim();
      if (!message) return;
      const now = Date.now();
      inc.status = status;
      inc.updatedAt = now;
      inc.resolvedAt = status === "resolved" ? now : null;
      inc.updates.push({
        id: "upd-" + now,
        incidentId: inc.id,
        status,
        message,
        createdByEmail: "admin@status.local (demo)",
        createdAt: now,
      });
      addAudit("incident.updated", "incident", inc.id, { status });
      saveState();
      showToast("Update posted to " + inc.title + ".");
      render();
    }
  });

  document.addEventListener("mouseover", (ev) => {
    const target = ev.target;
    if (!(target instanceof Element)) return;
    const tipText = target.getAttribute("data-tip");
    const tip = document.getElementById("tooltip");
    if (!tip) return;
    if (!tipText) {
      tip.classList.remove("visible");
      return;
    }
    const rect = target.getBoundingClientRect();
    tip.textContent = tipText;
    tip.style.left = rect.left + rect.width / 2 + "px";
    tip.style.top = rect.top + "px";
    tip.classList.add("visible");
  });

  document.addEventListener("mouseout", (ev) => {
    const target = ev.target;
    if (!(target instanceof Element)) return;
    if (!target.hasAttribute("data-tip")) return;
    const tip = document.getElementById("tooltip");
    if (tip) tip.classList.remove("visible");
  });

  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && modal) {
      modal = null;
      renderModal();
    }
  });

  render();
})();
`.trim();
}

function buildHtml(state: DemoState): string {
  const safeSeed = JSON.stringify(state).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Status Portal demo</title>
  <meta name="description" content="Demo of Status Portal: a public status page with 90 days of uptime, incidents, postmortems and an operator console.">
  <style>${buildDemoCss()}</style>
</head>
<body>
  <header class="container">
    <div class="header-inner">
      <span class="brand-title">Status Portal</span>
      <nav class="nav" aria-label="Views">
        <button type="button" class="tab-btn active" data-tab="public">Status</button>
        <button type="button" class="tab-btn" data-tab="admin">Operator console</button>
      </nav>
    </div>
    <p class="demo-note">Demo with sample data. Changes you make in the console stay in this browser.</p>
  </header>

  <main class="container main" id="app"></main>

  <footer class="footer container">
    <a href="https://github.com/ajkw7/status-portal">Source on GitHub</a>, <a href="./status.json">JSON</a>, <a href="./rss.xml">RSS</a>
  </footer>

  <div id="modal-root"></div>
  <div id="tooltip" class="tooltip" role="tooltip"></div>
  <div id="toast" class="toast" role="status" aria-live="polite"></div>

  <script>window.__STATUS_PORTAL_SEED__ = ${safeSeed};</script>
  <script>${buildDemoClientScript()}</script>
</body>
</html>
`;
}

function main(): void {
  const now = Date.now();
  const state = buildSeededState(now);
  const statusJson = buildStatusJson(state);
  const rssXml = buildRssXml(state);
  const html = buildHtml(state);

  rmSync(OUT_DIR, { recursive: true, force: true });
  mkdirSync(OUT_DIR, { recursive: true });

  writeFileSync(path.join(OUT_DIR, "index.html"), html, "utf8");
  writeFileSync(
    path.join(OUT_DIR, "status.json"),
    `${JSON.stringify(statusJson, null, 2)}\n`,
    "utf8"
  );
  writeFileSync(path.join(OUT_DIR, "rss.xml"), rssXml, "utf8");
  writeFileSync(path.join(OUT_DIR, ".nojekyll"), "", "utf8");

  console.log(`Generated static GitHub Pages demo in ${OUT_DIR}`);
}

main();
