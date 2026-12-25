import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gte, inArray, lt, max, ne, or, sql, type Column } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import {
  auditLogs,
  components,
  componentStatusEvents,
  dailyUptime,
  incidentComponents,
  incidents,
  incidentUpdates,
  postmortems,
  users,
} from "@/db/schema";
import {
  computeOverallStatus,
  parseActionItems,
  statusForSeverity,
  type ActionItem,
  type ComponentStatus,
  type IncidentSeverity,
  type IncidentStatus,
} from "./domain";
import {
  buildUptime,
  formatDay,
  uptimeWindowStart,
  type StatusEvent,
  type StoredUptimeDay,
  type UptimeDayDTO,
} from "./uptime";

export type { UptimeDayDTO };

export interface ComponentDTO {
  id: string;
  slug: string;
  name: string;
  groupName: string;
  description: string;
  status: ComponentStatus;
  displayOrder: number;
  updatedAt: number;
}

export interface ComponentWithUptimeDTO extends ComponentDTO {
  uptimeDays: UptimeDayDTO[];
  uptime90dPct: number;
}

export interface IncidentListItemDTO {
  id: string;
  title: string;
  status: IncidentStatus;
  severity: IncidentSeverity;
  impactSummary: string;
  createdAt: number;
  updatedAt: number;
  resolvedAt: number | null;
  components: { id: string; name: string; slug: string }[];
  postmortem: { slug: string; title: string; published: boolean } | null;
  latestUpdate: { status: IncidentStatus; message: string; createdAt: number } | null;
}

export interface IncidentDetailDTO extends IncidentListItemDTO {
  createdByName: string;
  updates: {
    id: string;
    status: IncidentStatus;
    message: string;
    createdAt: number;
    authorName: string;
  }[];
  postmortemDetail: {
    id: string;
    slug: string;
    title: string;
    summary: string;
    rootCause: string;
    impactDetails: string;
    actionItems: ActionItem[];
    published: boolean;
    publishedAt: number | null;
    updatedAt: number;
  } | null;
}

export interface IncidentFilterParams {
  status?: IncidentStatus;
  severity?: IncidentSeverity;
  componentId?: string;
  q?: string;
  page: number;
  pageSize: number;
}

export async function listComponents(): Promise<ComponentDTO[]> {
  const db = await getDb();
  return db
    .select({
      id: components.id,
      slug: components.slug,
      name: components.name,
      groupName: components.groupName,
      description: components.description,
      status: components.status,
      displayOrder: components.displayOrder,
      updatedAt: components.updatedAt,
    })
    .from(components)
    .orderBy(asc(components.displayOrder), asc(components.name));
}

/**
 * Unpublished postmortems are private, including that they exist. Pass
 * `includeDrafts` only for a signed-in user.
 */
async function attachIncidentRelations(
  rows: (typeof incidents.$inferSelect)[],
  includeDrafts: boolean
): Promise<IncidentListItemDTO[]> {
  if (rows.length === 0) {
    return [];
  }
  const db = await getDb();
  const ids = rows.map((r) => r.id);

  const [links, pms, updates] = await Promise.all([
    db
      .select({
        incidentId: incidentComponents.incidentId,
        id: components.id,
        name: components.name,
        slug: components.slug,
      })
      .from(incidentComponents)
      .innerJoin(components, eq(incidentComponents.componentId, components.id))
      .where(inArray(incidentComponents.incidentId, ids)),
    db
      .select({
        incidentId: postmortems.incidentId,
        slug: postmortems.slug,
        title: postmortems.title,
        published: postmortems.published,
      })
      .from(postmortems)
      .where(
        and(
          inArray(postmortems.incidentId, ids),
          includeDrafts ? undefined : eq(postmortems.published, true)
        )
      ),
    db
      .select({
        incidentId: incidentUpdates.incidentId,
        status: incidentUpdates.status,
        message: incidentUpdates.message,
        createdAt: incidentUpdates.createdAt,
      })
      .from(incidentUpdates)
      .where(inArray(incidentUpdates.incidentId, ids))
      .orderBy(desc(incidentUpdates.createdAt)),
  ]);

  const compMap = new Map<string, { id: string; name: string; slug: string }[]>();
  for (const link of links) {
    const arr = compMap.get(link.incidentId) ?? [];
    arr.push({ id: link.id, name: link.name, slug: link.slug });
    compMap.set(link.incidentId, arr);
  }

  const pmMap = new Map<
    string,
    { slug: string; title: string; published: boolean }
  >();
  for (const pm of pms) {
    pmMap.set(pm.incidentId, {
      slug: pm.slug,
      title: pm.title,
      published: Boolean(pm.published),
    });
  }

  const latestMap = new Map<
    string,
    { status: IncidentStatus; message: string; createdAt: number }
  >();
  for (const upd of updates) {
    if (!latestMap.has(upd.incidentId)) {
      latestMap.set(upd.incidentId, {
        status: upd.status,
        message: upd.message,
        createdAt: upd.createdAt,
      });
    }
  }

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    status: row.status,
    severity: row.severity,
    impactSummary: row.impactSummary,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    resolvedAt: row.resolvedAt,
    components: compMap.get(row.id) ?? [],
    postmortem: pmMap.get(row.id) ?? null,
    latestUpdate: latestMap.get(row.id) ?? null,
  }));
}

/** Status changes since the window start, plus the last one before it. */
async function listStatusEvents(windowStart: number) {
  const db = await getDb();
  const lastBefore = db
    .select({ id: max(componentStatusEvents.id) })
    .from(componentStatusEvents)
    .where(lt(componentStatusEvents.startedAt, windowStart))
    .groupBy(componentStatusEvents.componentId);
  return db
    .select()
    .from(componentStatusEvents)
    .where(
      or(
        gte(componentStatusEvents.startedAt, windowStart),
        inArray(componentStatusEvents.id, lastBefore)
      )
    )
    .orderBy(asc(componentStatusEvents.id));
}

function groupByComponent<T extends { componentId: string }>(
  rows: T[]
): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const arr = map.get(row.componentId) ?? [];
    arr.push(row);
    map.set(row.componentId, arr);
  }
  return map;
}

export async function getPublicStatusSnapshot() {
  const db = await getDb();
  const now = Date.now();
  const windowStart = uptimeWindowStart(now);
  const [compList, storedRows, eventRows, activeRows, recentResolvedRows, pmRows] =
    await Promise.all([
      listComponents(),
      db
        .select()
        .from(dailyUptime)
        .where(gte(dailyUptime.day, formatDay(windowStart))),
      listStatusEvents(windowStart),
      db
        .select()
        .from(incidents)
        .where(ne(incidents.status, "resolved"))
        .orderBy(desc(incidents.updatedAt)),
      db
        .select()
        .from(incidents)
        .where(eq(incidents.status, "resolved"))
        .orderBy(desc(incidents.resolvedAt), desc(incidents.updatedAt))
        .limit(10),
      db
        .select({
          id: postmortems.id,
          slug: postmortems.slug,
          incidentId: postmortems.incidentId,
          title: postmortems.title,
          summary: postmortems.summary,
          publishedAt: postmortems.publishedAt,
        })
        .from(postmortems)
        .where(eq(postmortems.published, true))
        .orderBy(desc(postmortems.publishedAt))
        .limit(10),
    ]);

  const storedByComponent = groupByComponent<
    StoredUptimeDay & { componentId: string }
  >(storedRows);
  const eventsByComponent = groupByComponent<
    StatusEvent & { componentId: string }
  >(eventRows);

  const componentsWithUptime: ComponentWithUptimeDTO[] = compList.map((c) => {
    const uptime = buildUptime(
      eventsByComponent.get(c.id) ?? [],
      storedByComponent.get(c.id) ?? [],
      now
    );
    return { ...c, uptimeDays: uptime.days, uptime90dPct: uptime.uptimePct };
  });

  const [activeIncidents, recentResolved] = await Promise.all([
    attachIncidentRelations(activeRows, false),
    attachIncidentRelations(recentResolvedRows, false),
  ]);

  const overallStatus = computeOverallStatus([
    ...compList.map((c) => c.status),
    ...activeRows.map((i) => statusForSeverity(i.severity)),
  ]);

  return {
    generatedAt: new Date(now).toISOString(),
    overallStatus,
    components: componentsWithUptime,
    activeIncidents,
    recentResolved,
    publishedPostmortems: pmRows,
  };
}

/** The latest incident updates with the incident they belong to, for the feed. */
export async function listRecentIncidentUpdates(limit: number) {
  const db = await getDb();
  return db
    .select({
      id: incidentUpdates.id,
      status: incidentUpdates.status,
      message: incidentUpdates.message,
      createdAt: incidentUpdates.createdAt,
      incidentId: incidents.id,
      incidentTitle: incidents.title,
    })
    .from(incidentUpdates)
    .innerJoin(incidents, eq(incidentUpdates.incidentId, incidents.id))
    .orderBy(desc(incidentUpdates.createdAt))
    .limit(limit);
}

export async function countActiveIncidents(): Promise<number> {
  const db = await getDb();
  return db.$count(incidents, ne(incidents.status, "resolved"));
}

function containsText(column: Column, text: string) {
  const pattern = `%${text.replace(/[\\%_]/g, "\\$&")}%`;
  return sql`${column} LIKE ${pattern} ESCAPE '\\'`;
}

export async function listIncidents(
  params: IncidentFilterParams,
  includeDrafts = false
) {
  const db = await getDb();
  const conditions = [];

  if (params.status) {
    conditions.push(eq(incidents.status, params.status));
  }
  if (params.severity) {
    conditions.push(eq(incidents.severity, params.severity));
  }
  if (params.q && params.q.length > 0) {
    conditions.push(
      or(
        containsText(incidents.title, params.q),
        containsText(incidents.impactSummary, params.q)
      )
    );
  }
  if (params.componentId) {
    const linked = await db
      .select({ incidentId: incidentComponents.incidentId })
      .from(incidentComponents)
      .where(eq(incidentComponents.componentId, params.componentId));
    const linkedIds = linked.map((l) => l.incidentId);
    if (linkedIds.length === 0) {
      return {
        items: [] as IncidentListItemDTO[],
        total: 0,
        page: params.page,
        pageSize: params.pageSize,
        totalPages: 1,
      };
    }
    conditions.push(inArray(incidents.id, linkedIds));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const offset = (params.page - 1) * params.pageSize;

  const [countRows, rows] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)` })
      .from(incidents)
      .where(whereClause),
    db
      .select()
      .from(incidents)
      .where(whereClause)
      .orderBy(desc(incidents.createdAt))
      .limit(params.pageSize)
      .offset(offset),
  ]);

  const total = Number(countRows[0]?.count ?? 0);
  const items = await attachIncidentRelations(rows, includeDrafts);

  return {
    items,
    total,
    page: params.page,
    pageSize: params.pageSize,
    totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
  };
}

export async function getIncidentDetail(
  id: string,
  includeDrafts = false
): Promise<IncidentDetailDTO | null> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(incidents)
    .where(eq(incidents.id, id))
    .limit(1);
  const incident = rows[0];
  if (!incident) {
    return null;
  }

  const [attachedList, authorRows, updateRows, pmRows] = await Promise.all([
    attachIncidentRelations([incident], includeDrafts),
    db
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, incident.createdById))
      .limit(1),
    db
      .select({
        id: incidentUpdates.id,
        status: incidentUpdates.status,
        message: incidentUpdates.message,
        createdAt: incidentUpdates.createdAt,
        authorName: users.name,
      })
      .from(incidentUpdates)
      .innerJoin(users, eq(incidentUpdates.createdById, users.id))
      .where(eq(incidentUpdates.incidentId, id))
      .orderBy(desc(incidentUpdates.createdAt)),
    db
      .select()
      .from(postmortems)
      .where(
        and(
          eq(postmortems.incidentId, id),
          includeDrafts ? undefined : eq(postmortems.published, true)
        )
      )
      .limit(1),
  ]);

  const attached = attachedList[0];
  if (!attached) {
    return null;
  }

  const pm = pmRows[0];
  return {
    ...attached,
    createdByName: authorRows[0]?.name ?? "System",
    updates: updateRows,
    postmortemDetail: pm
      ? {
          id: pm.id,
          slug: pm.slug,
          title: pm.title,
          summary: pm.summary,
          rootCause: pm.rootCause,
          impactDetails: pm.impactDetails,
          actionItems: parseActionItems(pm.actionItemsJson),
          published: Boolean(pm.published),
          publishedAt: pm.publishedAt,
          updatedAt: pm.updatedAt,
        }
      : null,
  };
}

export async function getPostmortemBySlug(
  slug: string,
  includeDraft = false
) {
  const db = await getDb();
  const rows = await db
    .select()
    .from(postmortems)
    .where(
      includeDraft
        ? eq(postmortems.slug, slug)
        : and(eq(postmortems.slug, slug), eq(postmortems.published, true))
    )
    .limit(1);
  const pm = rows[0];
  if (!pm) {
    return null;
  }
  const incident = await getIncidentDetail(pm.incidentId, includeDraft);
  return {
    id: pm.id,
    slug: pm.slug,
    incidentId: pm.incidentId,
    title: pm.title,
    summary: pm.summary,
    rootCause: pm.rootCause,
    impactDetails: pm.impactDetails,
    actionItems: parseActionItems(pm.actionItemsJson),
    published: Boolean(pm.published),
    publishedAt: pm.publishedAt,
    updatedAt: pm.updatedAt,
    incident,
  };
}

/** Takes the transaction of the change, so that neither exists without the other. */
export async function recordAuditLog(
  tx: DbExecutor,
  entry: {
    actorId: string;
    actorEmail: string;
    action: string;
    targetType: string;
    targetId: string;
    details: Record<string, unknown>;
  }
): Promise<void> {
  await tx.insert(auditLogs).values({
    id: randomUUID(),
    actorId: entry.actorId,
    actorEmail: entry.actorEmail,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    detailsJson: JSON.stringify(entry.details),
    createdAt: Date.now(),
  });
}

export async function listAuditLogs(page: number, pageSize: number) {
  const db = await getDb();
  const offset = (page - 1) * pageSize;

  const [countRows, rows] = await Promise.all([
    db.select({ count: sql<number>`count(*)` }).from(auditLogs),
    db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(pageSize)
      .offset(offset),
  ]);

  const total = Number(countRows[0]?.count ?? 0);
  return {
    items: rows.map((r) => ({
      id: r.id,
      actorEmail: r.actorEmail,
      action: r.action,
      targetType: r.targetType,
      targetId: r.targetId,
      details: r.detailsJson,
      createdAt: r.createdAt,
    })),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}
