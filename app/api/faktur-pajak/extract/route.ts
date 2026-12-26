import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/session";
import { BadRequest, assertSameOrigin, handle, jsonBody } from "@/lib/http";
import { readNpwp } from "@/lib/fakturPajak";

export const maxDuration = 60;

const clean = (v: unknown) => {
  const img = typeof v === "string" ? v.replace(/^data:image\/jpeg;base64,/, "") : "";
  if (!img || img.length > 3_000_000 || !/^[A-Za-z0-9+/=]+$/.test(img)) throw new BadRequest("Gambar tidak valid");
  return img;
};

/** Admin: NPWP card page(s) + optional receipt pages (compressed JPEG, base64) → Faktur Pajak form fields. */
export async function POST(req: Request) {
  return handle(async () => {
    assertSameOrigin(req);
    await requireAdmin();
    const b = await jsonBody<{ npwp?: unknown; receipts?: unknown }>(req);
    const npwp = Array.isArray(b.npwp) ? b.npwp.map(clean) : [];
    const receipts = Array.isArray(b.receipts) ? b.receipts.map(clean) : [];
    if (!npwp.length || npwp.length > 2 || receipts.length > 2) throw new BadRequest("1–2 foto NPWP dan maks. 2 struk");
    if ([...npwp, ...receipts].reduce((a, x) => a + x.length, 0) > 4_200_000) throw new BadRequest("Gambar terlalu besar");
    return NextResponse.json(await readNpwp(npwp, receipts), { headers: { "Cache-Control": "no-store" } });
  });
}
