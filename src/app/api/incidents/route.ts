import { randomUUID } from "node:crypto";
import { inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { withTransaction } from "@/db/client";
import {
  components,
  incidentComponents,
  incidents,
  incidentUpdates,
} from "@/db/schema";
import { getCurrentUser, requireAuth } from "@/lib/auth";
import { setStatusForIncident } from "@/lib/component-status";
import {
  getIncidentDetail,
  listIncidents,
  recordAuditLog,
} from "@/lib/queries";
import { createIncidentSchema, incidentFilterSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const raw = {
    status: searchParams.get("status") || undefined,
    severity: searchParams.get("severity") || undefined,
    componentId: searchParams.get("componentId") || undefined,
    q: searchParams.get("q") || undefined,
    page: searchParams.get("page") || undefined,
    pageSize: searchParams.get("pageSize") || undefined,
  };

  const parsed = incidentFilterSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid filter parameters", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  // Signed-in users also get unpublished postmortems.
  const user = await getCurrentUser();
  const result = await listIncidents(parsed.data, Boolean(user));
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) {
    return auth.response;
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = createIncidentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid incident payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const now = Date.now();
  const incidentId = `inc-${randomUUID().slice(0, 8)}`;
  const uniqueCompIds = [...new Set(parsed.data.componentIds)];

  const unknownIds = await withTransaction(async (tx) => {
    if (uniqueCompIds.length > 0) {
      const known = await tx
        .select({ id: components.id })
        .from(components)
        .where(inArray(components.id, uniqueCompIds));
      const knownIds = new Set(known.map((c) => c.id));
      const unknown = uniqueCompIds.filter((id) => !knownIds.has(id));
      if (unknown.length > 0) {
        return unknown;
      }
    }

    await tx.insert(incidents).values({
      id: incidentId,
      title: parsed.data.title,
      status: parsed.data.status,
      severity: parsed.data.severity,
      impactSummary: parsed.data.impactSummary,
      createdById: auth.user.id,
      createdAt: now,
      updatedAt: now,
      resolvedAt: parsed.data.status === "resolved" ? now : null,
    });

    if (uniqueCompIds.length > 0) {
      await tx
        .insert(incidentComponents)
        .values(uniqueCompIds.map((componentId) => ({ incidentId, componentId })));
    }

    await tx.insert(incidentUpdates).values({
      id: randomUUID(),
      incidentId,
      status: parsed.data.status,
      message: parsed.data.message,
      createdById: auth.user.id,
      createdAt: now,
    });

    await recordAuditLog(tx, {
      actorId: auth.user.id,
      actorEmail: auth.user.email,
      action: "incident.created",
      targetType: "incident",
      targetId: incidentId,
      details: {
        title: parsed.data.title,
        severity: parsed.data.severity,
        status: parsed.data.status,
        componentIds: uniqueCompIds,
      },
    });

    if (parsed.data.applyComponentStatus) {
      await setStatusForIncident(tx, {
        actor: auth.user,
        incidentId,
        componentIds: uniqueCompIds,
        status: parsed.data.applyComponentStatus,
        now,
      });
    }
    return [];
  });
  if (unknownIds.length > 0) {
    return NextResponse.json(
      { error: `Unknown component: ${unknownIds.join(", ")}` },
      { status: 400 }
    );
  }

  const detail = await getIncidentDetail(incidentId, true);
  return NextResponse.json({ incident: detail }, { status: 201 });
}
