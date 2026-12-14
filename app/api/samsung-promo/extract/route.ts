import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/session";
import { BadRequest, assertSameOrigin, handle, jsonBody } from "@/lib/http";
import { readSamsungSection } from "@/lib/samsungPromoAi";

export const maxDuration = 60;

const str = (v: unknown, max: number) => String(v ?? "").slice(0, max);

/**
 * Admin: pictures of one section of the Samsung promo deck (.pptx, unpacked in the browser) → what the
 * AI reads in them (summary rows, detail sheets, PWP pairs). Nothing is stored; the browser assembles
 * all sections and saves through POST /api/samsung-promo.
 */
export async function POST(req: Request) {
  return handle(async () => {
    assertSameOrigin(req);
    await requireAdmin();
    const b = await jsonBody<{ title?: unknown; cover?: unknown; context?: unknown; images?: unknown }>(req);
    if (!Array.isArray(b.images) || !b.images.length || b.images.length > 8) throw new BadRequest("1–8 gambar per permintaan");
    const images = b.images.map((x) => {
      const img = typeof x === "string" ? x.replace(/^data:image\/jpeg;base64,/, "") : "";
      if (!img || !/^[A-Za-z0-9+/=]+$/.test(img)) throw new BadRequest("Gambar tidak valid");
      return img;
    });
    if (images.reduce((a, x) => a + x.length, 0) > 4_200_000) throw new BadRequest("Gambar terlalu besar");
    const data = await readSamsungSection(images, str(b.title, 200), str(b.cover, 300), str(b.context, 6000));
    return NextResponse.json({ data }, { headers: { "Cache-Control": "no-store" } });
  });
}
