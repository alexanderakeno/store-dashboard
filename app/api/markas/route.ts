import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/auth/session";
import { handle } from "@/lib/http";
import { markasBrief } from "@/lib/markasBrief";

/** Owner only: the live store brief the Markas AI 3D agents read (read-only). */
export async function GET() {
  return handle(async () => {
    await requireOwner();
    return NextResponse.json(await markasBrief(), { headers: { "Cache-Control": "private, no-store" } });
  });
}
