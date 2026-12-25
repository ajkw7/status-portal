import { NextResponse } from "next/server";
import { listComponents } from "@/lib/queries";

export const dynamic = "force-dynamic";

export async function GET() {
  const items = await listComponents();
  return NextResponse.json({ components: items });
}
