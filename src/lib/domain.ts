export const COMPONENT_STATUSES = [
  "operational",
  "degraded_performance",
  "partial_outage",
  "major_outage",
  "maintenance",
] as const;
export type ComponentStatus = (typeof COMPONENT_STATUSES)[number];

export const INCIDENT_STATUSES = [
  "investigating",
  "identified",
  "monitoring",
  "resolved",
] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

export const INCIDENT_SEVERITIES = [
  "minor",
  "major",
  "critical",
  "maintenance",
] as const;
export type IncidentSeverity = (typeof INCIDENT_SEVERITIES)[number];

export const USER_ROLES = ["admin", "operator"] as const;
export type UserRole = (typeof USER_ROLES)[number];

/** Operators run incidents and write drafts. What is said for good is up to admins. */
export function canPublishPostmortems(role: UserRole): boolean {
  return role === "admin";
}

/** The audit log is there to check on operators, and holds the addresses of all users. */
export function canReadAuditLog(role: UserRole): boolean {
  return role === "admin";
}

export interface ActionItem {
  title: string;
  owner: string;
  status: "open" | "in_progress" | "done";
}

export const STATUS_PRIORITY: Record<ComponentStatus, number> = {
  operational: 0,
  maintenance: 1,
  degraded_performance: 2,
  partial_outage: 3,
  major_outage: 4,
};

export function computeOverallStatus(
  statuses: readonly ComponentStatus[]
): ComponentStatus {
  if (statuses.length === 0) {
    return "operational";
  }
  let worst: ComponentStatus = "operational";
  for (const status of statuses) {
    if (STATUS_PRIORITY[status] > STATUS_PRIORITY[worst]) {
      worst = status;
    }
  }
  return worst;
}

const SEVERITY_STATUS: Record<IncidentSeverity, ComponentStatus> = {
  minor: "degraded_performance",
  major: "partial_outage",
  critical: "major_outage",
  maintenance: "maintenance",
};

/** The overall status that an active incident of this severity implies. */
export function statusForSeverity(severity: IncidentSeverity): ComponentStatus {
  return SEVERITY_STATUS[severity];
}

const ALLOWED_TRANSITIONS: Record<IncidentStatus, readonly IncidentStatus[]> = {
  investigating: ["investigating", "identified", "monitoring", "resolved"],
  identified: ["investigating", "identified", "monitoring", "resolved"],
  monitoring: ["investigating", "identified", "monitoring", "resolved"],
  resolved: ["resolved", "investigating"],
};

export function canTransitionIncident(
  from: IncidentStatus,
  to: IncidentStatus
): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function slugify(text: string): string {
  const cleaned = text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned.length > 0 ? cleaned.slice(0, 80) : "item";
}

export function escapeXml(text: string): string {
  return text
    // Characters that XML 1.0 does not allow, not even escaped.
    .replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

const STATUS_LABELS: Record<string, string> = {
  operational: "Operational",
  degraded_performance: "Degraded Performance",
  partial_outage: "Partial Outage",
  major_outage: "Major Outage",
  maintenance: "Maintenance",
  investigating: "Investigating",
  identified: "Identified",
  monitoring: "Monitoring",
  resolved: "Resolved",
  minor: "Minor",
  major: "Major",
  critical: "Critical",
  open: "Open",
  in_progress: "In Progress",
  done: "Done",
};

export function formatStatusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status.replace(/_/g, " ");
}

export function formatOverallHeadline(status: ComponentStatus): string {
  switch (status) {
    case "operational":
      return "All Systems Operational";
    case "degraded_performance":
      return "Degraded System Performance";
    case "partial_outage":
      return "Partial System Outage";
    case "major_outage":
      return "Major System Outage";
    case "maintenance":
      return "Scheduled Maintenance in Progress";
  }
}

export function parseActionItems(rawJson: string): ActionItem[] {
  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const items: ActionItem[] = [];
    for (const entry of parsed.slice(0, 50)) {
      if (
        entry &&
        typeof entry === "object" &&
        "title" in entry &&
        "owner" in entry &&
        "status" in entry
      ) {
        const rec = entry as Record<string, unknown>;
        const status =
          rec.status === "open" ||
          rec.status === "in_progress" ||
          rec.status === "done"
            ? rec.status
            : "open";
        items.push({
          title: String(rec.title),
          owner: String(rec.owner),
          status,
        });
      }
    }
    return items;
  } catch {
    return [];
  }
}
