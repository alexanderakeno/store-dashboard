import { NextResponse } from "next/server";
import { appConfig } from "@/config/app";
import { requireOwner } from "@/lib/auth/session";
import { BadRequest, assertSameOrigin, handle, jsonBody } from "@/lib/http";
import { readBankLetter } from "@/lib/bankPromoAi";
import { cleanLetter } from "@/lib/domain/bankPromo";
import { todayIn } from "@/lib/domain/period";

export const maxDuration = 60;

const MIMES = new Set(["application/pdf", "image/jpeg", "image/png"]);

/**
 * Admin: program letter → structured promo (NOT stored; the admin checks it, then saves via POST /api/bank-promo).
 * Body: `{ name, mime, data }` (base64 PDF / image, ≤ 3 MB) or `{ name, text }` (Excel read in the browser).
 */
export async function POST(req: Request) {
  return handle(async () => {
    assertSameOrigin(req);
    await requireOwner();
    const b = await jsonBody<{ name?: unknown; mime?: unknown; data?: unknown; text?: unknown }>(req);
    const name = String(b.name ?? "promo").slice(0, 200);
    const cfg = appConfig();
    const store = [cfg.storeName, cfg.storeCode].filter(Boolean).join(" ") || "Digiplus";
    const today = todayIn(cfg.timeZone);
    let raw: unknown;
    if (typeof b.text === "string") {
      if (!b.text.trim() || b.text.length > 200_000) throw new BadRequest("Isi file kosong / terlalu besar");
      raw = await readBankLetter({ text: b.text }, store, today);
    } else {
      const mime = String(b.mime ?? "");
      const data = typeof b.data === "string" ? b.data.replace(/^data:[^,]+,/, "") : "";
      if (!MIMES.has(mime)) throw new BadRequest("Format file harus PDF, JPG/PNG atau Excel");
      if (!data || data.length > 4_000_000 || !/^[A-Za-z0-9+/=]+$/.test(data)) throw new BadRequest("File tidak valid / lebih dari 3 MB");
      raw = await readBankLetter({ file: { mime, data } }, store, today);
    }
    const letter = cleanLetter(raw, name);
    if (!letter.items.length) throw new BadRequest("Tidak ditemukan promo bank / BNPL yang berlaku untuk toko ini di file tersebut");
    return NextResponse.json({ letter }, { headers: { "Cache-Control": "no-store" } });
  });
}
