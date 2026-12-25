import { and, eq, inArray, ne } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { components, incidentComponents, incidents } from "@/db/schema";
import type { AuthenticatedUser } from "./auth";
import type { ComponentStatus } from "./domain";
import { recordAuditLog } from "./queries";

export interface ComponentRef {
  id: string;
  name: string;
}

/** What resolving an incident did to the components linked to it. */
export interface RestoreResult {
  restored: ComponentRef[];
  /** Left as they are because another unresolved incident affects them. */
  stillAffected: ComponentRef[];
}

/** Sets the status of components on behalf of an incident, with audit records. */
export async function setStatusForIncident(
  tx: DbExecutor,
  change: {
    actor: AuthenticatedUser;
    incidentId: string;
    componentIds: string[];
    status: ComponentStatus;
    now: number;
  }
): Promise<ComponentRef[]> {
  if (change.componentIds.length === 0) {
    return [];
  }
  const changing = await tx
    .select({
      id: components.id,
      name: components.name,
      status: components.status,
    })
    .from(components)
    .where(
      and(
        inArray(components.id, change.componentIds),
        ne(components.status, change.status)
      )
    );
  for (const comp of changing) {
    await tx
      .update(components)
      .set({ status: change.status, updatedAt: change.now })
      .where(eq(components.id, comp.id));
    await recordAuditLog(tx, {
      actorId: change.actor.id,
      actorEmail: change.actor.email,
      action: "component.status_updated",
      targetType: "component",
      targetId: comp.id,
      details: {
        name: comp.name,
        from: comp.status,
        to: change.status,
        incidentId: change.incidentId,
      },
    });
  }
  return changing.map(({ id, name }) => ({ id, name }));
}

export async function restoreComponentsOfIncident(
  tx: DbExecutor,
  change: { actor: AuthenticatedUser; incidentId: string; now: number }
): Promise<RestoreResult> {
  const linked = await tx
    .select({ id: components.id, name: components.name })
    .from(incidentComponents)
    .innerJoin(components, eq(incidentComponents.componentId, components.id))
    .where(eq(incidentComponents.incidentId, change.incidentId));
  const affectedElsewhere = await tx
    .selectDistinct({ id: incidentComponents.componentId })
    .from(incidentComponents)
    .innerJoin(incidents, eq(incidentComponents.incidentId, incidents.id))
    .where(
      and(
        ne(incidents.id, change.incidentId),
        ne(incidents.status, "resolved")
      )
    );
  const affectedIds = new Set(affectedElsewhere.map((row) => row.id));

  const restored = await setStatusForIncident(tx, {
    ...change,
    componentIds: linked.filter((c) => !affectedIds.has(c.id)).map((c) => c.id),
    status: "operational",
  });
  return {
    restored,
    stillAffected: linked.filter((c) => affectedIds.has(c.id)),
  };
}
