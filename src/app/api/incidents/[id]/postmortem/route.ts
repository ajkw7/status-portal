import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { withTransaction, type DbExecutor } from "@/db/client";
import { incidents, postmortems } from "@/db/schema";
import { requireAuth } from "@/lib/auth";
import { canPublishPostmortems, slugify } from "@/lib/domain";
import { recordAuditLog } from "@/lib/queries";
import { upsertPostmortemSchema } from "@/lib/validation";

async function findUniqueSlug(
  tx: DbExecutor,
  baseTitle: string
): Promise<string> {
  const base = slugify(baseTitle);
  for (let suffix = 0; suffix < 20; suffix += 1) {
    const candidate = suffix === 0 ? base : `${base}-${suffix + 1}`;
    const rows = await tx
      .select({ id: postmortems.id })
      .from(postmortems)
      .where(eq(postmortems.slug, candidate))
      .limit(1);
    if (!rows[0]) {
      return candidate;
    }
  }
  return `${base}-${randomUUID().slice(0, 6)}`;
}

type SaveOutcome =
  | { kind: "not_found" }
  | { kind: "conflict" }
  | { kind: "admins_only" }
  | { kind: "saved"; postmortem: typeof postmortems.$inferSelect };

export async function PUT(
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

  const parsed = upsertPostmortemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid postmortem payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { expectedUpdatedAt, actionItems, ...content } = parsed.data;
  const outcome = await withTransaction<SaveOutcome>(async (tx) => {
    const incidentRows = await tx
      .select({ id: incidents.id })
      .from(incidents)
      .where(eq(incidents.id, id))
      .limit(1);
    if (!incidentRows[0]) {
      return { kind: "not_found" };
    }

    const existingRows = await tx
      .select()
      .from(postmortems)
      .where(eq(postmortems.incidentId, id))
      .limit(1);
    const existing = existingRows[0];
    if ((existing?.updatedAt ?? null) !== (expectedUpdatedAt ?? null)) {
      return { kind: "conflict" };
    }
    // Changing or withdrawing a published one is as public as publishing it.
    if (
      (content.published || existing?.published) &&
      !canPublishPostmortems(auth.user.role)
    ) {
      return { kind: "admins_only" };
    }

    // Always later than before, since it tells versions apart.
    const now = Math.max(Date.now(), (existing?.updatedAt ?? 0) + 1);
    const values = {
      ...content,
      actionItemsJson: JSON.stringify(actionItems),
      publishedAt: content.published ? existing?.publishedAt ?? now : null,
      updatedAt: now,
    };
    const savedRows = existing
      ? await tx
          .update(postmortems)
          .set(values)
          .where(eq(postmortems.id, existing.id))
          .returning()
      : await tx
          .insert(postmortems)
          .values({
            ...values,
            id: `pm-${randomUUID().slice(0, 8)}`,
            slug: await findUniqueSlug(tx, content.title),
            incidentId: id,
          })
          .returning();
    const saved = savedRows[0];
    if (!saved) {
      throw new Error("Postmortem was not saved");
    }

    await recordAuditLog(tx, {
      actorId: auth.user.id,
      actorEmail: auth.user.email,
      action: content.published ? "postmortem.published" : "postmortem.saved",
      targetType: "postmortem",
      targetId: saved.id,
      details: {
        incidentId: id,
        slug: saved.slug,
        published: content.published,
      },
    });
    return { kind: "saved", postmortem: saved };
  });

  if (outcome.kind === "not_found") {
    return NextResponse.json({ error: "Incident not found" }, { status: 404 });
  }
  if (outcome.kind === "conflict") {
    return NextResponse.json(
      {
        error:
          "This postmortem was changed since you opened it. Nothing was saved.",
        conflict: true,
      },
      { status: 409 }
    );
  }

  if (outcome.kind === "admins_only") {
    return NextResponse.json(
      {
        error:
          "Only an admin can publish a postmortem or change a published one. Nothing was saved.",
      },
      { status: 403 }
    );
  }

  return NextResponse.json({
    postmortem: { ...outcome.postmortem, actionItems },
  });
}
