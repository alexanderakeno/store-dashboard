import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/session";
import { BadRequest, assertSameOrigin, handle, jsonBody } from "@/lib/http";
import { extractReceipt, extractReceipts, lastAi } from "@/lib/pettyCash";

export const maxDuration = 60;

const clean = (v: unknown) => {
  const img = typeof v === "string" ? v.replace(/^data:image\/jpeg;base64,/, "") : "";
  if (!img || img.length > 4_000_000 || !/^[A-Za-z0-9+/=]+$/.test(img)) throw new BadRequest("Gambar tidak valid");
  return img;
};

/** "gemini-2.5-flash 4200ms" (+ models that were busy) — for diagnosing slow reads. */
const aiInfo = () => `${lastAi.model} ${lastAi.ms}ms${lastAi.tried ? ` | ${lastAi.tried}` : ""}`.replace(/[^\x20-\x7e]/g, "").slice(0, 300);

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
      const items = await extractReceipts(images);
      return NextResponse.json({ items }, { headers: { "Cache-Control": "no-store", "x-ai": aiInfo() } });
    }
    const r = await extractReceipt(clean(b.image));
    return NextResponse.json(r, { headers: { "Cache-Control": "no-store", "x-ai": aiInfo() } });
  });
}
