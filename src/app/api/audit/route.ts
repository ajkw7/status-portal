import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { canReadAuditLog } from "@/lib/domain";
import { listAuditLogs } from "@/lib/queries";
import { paginationSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireAuth(canReadAuditLog);
  if (!auth.ok) {
    return auth.response;
  }

  const { searchParams } = new URL(request.url);
  const parsed = paginationSchema.safeParse({
    page: searchParams.get("page") || undefined,
    pageSize: searchParams.get("pageSize") || undefined,
  });
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid pagination parameters", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const result = await listAuditLogs(parsed.data.page, parsed.data.pageSize);
  return NextResponse.json(result);
}
