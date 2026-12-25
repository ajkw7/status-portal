import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { withTransaction } from "@/db/client";
import { components } from "@/db/schema";
import { requireAuth } from "@/lib/auth";
import { recordAuditLog } from "@/lib/queries";
import { updateComponentSchema } from "@/lib/validation";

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

  const parsed = updateComponentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid component update payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const updated = await withTransaction(async (tx) => {
    const existingRows = await tx
      .select()
      .from(components)
      .where(eq(components.id, id))
      .limit(1);
    const existing = existingRows[0];
    if (!existing) {
      return null;
    }

    const changes = {
      status: parsed.data.status,
      description: parsed.data.description ?? existing.description,
      updatedAt: Date.now(),
    };
    await tx.update(components).set(changes).where(eq(components.id, id));

    await recordAuditLog(tx, {
      actorId: auth.user.id,
      actorEmail: auth.user.email,
      action: "component.status_updated",
      targetType: "component",
      targetId: id,
      details: {
        name: existing.name,
        from: existing.status,
        to: parsed.data.status,
      },
    });
    return { ...existing, ...changes };
  });
  if (!updated) {
    return NextResponse.json({ error: "Component not found" }, { status: 404 });
  }

  return NextResponse.json({ component: updated });
}
