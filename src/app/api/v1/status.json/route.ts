import { NextResponse } from "next/server";
import { getPublicStatusSnapshot } from "@/lib/queries";

export const dynamic = "force-dynamic";

export async function GET() {
  const snapshot = await getPublicStatusSnapshot();
  return NextResponse.json(snapshot, {
    headers: {
      "Cache-Control": "no-store",
    },
  });
}
