import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { withTransaction } from "@/db/client";
import { incidents, incidentUpdates } from "@/db/schema";
import { getCurrentUser, requireAuth } from "@/lib/auth";
import {
  restoreComponentsOfIncident,
  type RestoreResult,
} from "@/lib/component-status";
import {
  canTransitionIncident,
  formatStatusLabel,
  type IncidentStatus,
} from "@/lib/domain";
import { getIncidentDetail, recordAuditLog } from "@/lib/queries";
import { updateIncidentSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

type UpdateOutcome =
  | { kind: "not_found" }
  | { kind: "conflict"; error: string; currentStatus: IncidentStatus }
  | { kind: "updated"; components: RestoreResult | null };

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  // Signed-in users also get an unpublished postmortem.
  const user = await getCurrentUser();
  const incident = await getIncidentDetail(id, Boolean(user));
  if (!incident) {
    return NextResponse.json({ error: "Incident not found" }, { status: 404 });
  }
  return NextResponse.json(
    { incident },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = updateIncidentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid update payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const outcome = await withTransaction<UpdateOutcome>(async (tx) => {
    const rows = await tx
      .select()
      .from(incidents)
      .where(eq(incidents.id, id))
      .limit(1);
    const existing = rows[0];
    if (!existing) {
      return { kind: "not_found" };
    }

    const { status, expectedStatus } = parsed.data;
    const reopens = existing.status === "resolved" && status !== "resolved";
    if (expectedStatus ? expectedStatus !== existing.status : reopens) {
      return {
        kind: "conflict",
        error: `This incident is now ${formatStatusLabel(existing.status)}. Your update was not posted; check the status and post it again`,
        currentStatus: existing.status,
      };
    }
    if (!canTransitionIncident(existing.status, status)) {
      return {
        kind: "conflict",
        error: `Cannot transition incident from ${existing.status} to ${status}`,
        currentStatus: existing.status,
      };
    }

    const now = Date.now();
    await tx
      .update(incidents)
      .set({
        status,
        updatedAt: now,
        resolvedAt: status === "resolved" ? existing.resolvedAt ?? now : null,
      })
      .where(eq(incidents.id, id));

    await tx.insert(incidentUpdates).values({
      id: randomUUID(),
      incidentId: id,
      status,
      message: parsed.data.message,
      createdById: auth.user.id,
      createdAt: now,
    });

    await recordAuditLog(tx, {
      actorId: auth.user.id,
      actorEmail: auth.user.email,
      action: "incident.updated",
      targetType: "incident",
      targetId: id,
      details: {
        from: existing.status,
        to: status,
        message: parsed.data.message.slice(0, 120),
      },
    });

    // A note on an incident that is already resolved must not touch components.
    const resolves = status === "resolved" && existing.status !== "resolved";
    return {
      kind: "updated",
      components:
        resolves && parsed.data.restoreComponentsOnResolve
          ? await restoreComponentsOfIncident(tx, {
              actor: auth.user,
              incidentId: id,
              now,
            })
          : null,
    };
  });

  if (outcome.kind === "not_found") {
    return NextResponse.json({ error: "Incident not found" }, { status: 404 });
  }
  if (outcome.kind === "conflict") {
    return NextResponse.json(
      { error: outcome.error, currentStatus: outcome.currentStatus },
      { status: 409 }
    );
  }

  const detail = await getIncidentDetail(id, true);
  return NextResponse.json({ incident: detail, components: outcome.components });
}
