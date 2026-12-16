import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/auth/session";
import { BadRequest, assertSameOrigin, handle, jsonBody } from "@/lib/http";
import { dataSource } from "@/lib/repositories";
import { cleanLetter } from "@/lib/domain/bankPromo";
import { TEMPLATE_HEADER, parseTemplate } from "@/lib/parsers/promoTemplate";
import type { RawPromo } from "@/lib/repositories/types";

export const maxDuration = 60;

/** Template area of the "Raw Promo" tab → a promo letter (same check as every other import). */
function toLetter(r: RawPromo) {
  if (!r.template.length) return null;
  const grids = { Promo: [[...TEMPLATE_HEADER], ...r.template], "S&K": r.terms.map((t) => [t]) };
  const letter = cleanLetter(parseTemplate(grids, r.source || "Raw Promo"), r.source || "Raw Promo");
  return letter.items.length ? letter : null;
}

const rows = (v: unknown, max: number): unknown[][] => (Array.isArray(v) ? v.slice(0, max).map((r) => (Array.isArray(r) ? r.slice(0, 40) : [])) : []);

/** Admin: read the promo currently in the Google Sheet tab "Raw Promo" (edited there by hand or by the last upload). */
export async function GET() {
  return handle(async () => {
    await requireOwner();
    const r = await dataSource().getRawPromo();
    return NextResponse.json({ source: r.source, rawRows: r.raw.length, letter: toLetter(r) }, { headers: { "Cache-Control": "no-store" } });
  });
}

/** Admin: a new upload — clear "Raw Promo", write the raw file + its template rows, then read it back. */
export async function POST(req: Request) {
  return handle(async () => {
    assertSameOrigin(req);
    await requireOwner();
    const b = await jsonBody<{ source?: unknown; template?: unknown; terms?: unknown; raw?: unknown }>(req);
    const source = String(b.source ?? "").slice(0, 200);
    if (!source) throw new BadRequest("Nama file kosong");
    const input: RawPromo = {
      source,
      template: rows(b.template, 2000),
      terms: Array.isArray(b.terms) ? b.terms.slice(0, 200).map((t) => String(t ?? "").slice(0, 1000)).filter(Boolean) : [],
      raw: rows(b.raw, 3000),
    };
    await dataSource().saveRawPromo(input);
    const back = await dataSource().getRawPromo();
    return NextResponse.json({ source, rawRows: back.raw.length, letter: toLetter(back) }, { headers: { "Cache-Control": "no-store" } });
  });
}
