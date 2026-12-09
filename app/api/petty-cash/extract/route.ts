import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/session";
import { BadRequest, assertSameOrigin, handle, jsonBody } from "@/lib/http";
import { extractReceipt, extractReceipts } from "@/lib/pettyCash";

export const maxDuration = 60;

const clean = (v: unknown) => {
  const img = typeof v === "string" ? v.replace(/^data:image\/jpeg;base64,/, "") : "";
  if (!img || img.length > 4_000_000 || !/^[A-Za-z0-9+/=]+$/.test(img)) throw new BadRequest("Gambar tidak valid");
  return img;
};

/**
 * Admin: compressed receipt page(s) (JPEG, base64) → date, description, account, amount. Nothing is stored.
 * `{ image }` = one page; `{ images: [...] }` = up to 4 pages in one AI call → `{ items: [...] }` in the same order.
 */
export async function POST(req: Request) {
  return handle(async () => {
    assertSameOrigin(req);
    await requireAdmin();
    const b = await jsonBody<{ image?: unknown; images?: unknown }>(req);
    if (Array.isArray(b.images)) {
      if (!b.images.length || b.images.length > 4) throw new BadRequest("1–4 gambar per permintaan");
      const images = b.images.map(clean);
      if (images.reduce((a, x) => a + x.length, 0) > 4_200_000) throw new BadRequest("Gambar terlalu besar");
      return NextResponse.json({ items: await extractReceipts(images) }, { headers: { "Cache-Control": "no-store" } });
    }
    const r = await extractReceipt(clean(b.image));
    return NextResponse.json(r, { headers: { "Cache-Control": "no-store" } });
  });
}
