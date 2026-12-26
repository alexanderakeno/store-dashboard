import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/auth/session";
import { handle } from "@/lib/http";
import { OWNER_SIGNATURE_PNG } from "@/lib/assets/ownerSignature";

/** The owner's signature image for the Faktur Pajak PDF — owner session only, never cached. */
export async function GET() {
  return handle(async () => {
    await requireOwner();
    return new NextResponse(Buffer.from(OWNER_SIGNATURE_PNG, "base64"), { headers: { "Content-Type": "image/png", "Cache-Control": "private, no-store" } });
  });
}
