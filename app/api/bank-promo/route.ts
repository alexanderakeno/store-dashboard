import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/session";
import { BadRequest, assertSameOrigin, handle, jsonBody } from "@/lib/http";
import { invalidate } from "@/lib/cache";
import { dataSource } from "@/lib/repositories";
import { cleanLetter } from "@/lib/domain/bankPromo";
import type { BankPromoLetter } from "@/types/bankPromo";

/** One letter is one sheet cell (max 50.000 characters). */
const CELL_MAX = 48_000;

/** Admin: save a checked letter (replaces a stored letter with the same id or file name). */
export async function POST(req: Request) {
  return handle(async () => {
    assertSameOrigin(req);
    const s = await requireAdmin();
    const b = await jsonBody<{ letter?: unknown; source?: unknown }>(req);
    const clean = cleanLetter(b.letter, String((b.letter as { source?: unknown })?.source ?? b.source ?? ""));
    if (!clean.items.length) throw new BadRequest("Tidak ada promo untuk disimpan");
    const letter: BankPromoLetter = { ...clean, updatedAt: new Date().toISOString(), updatedBy: s.nik };
    if (JSON.stringify(letter).length > CELL_MAX) throw new BadRequest("Promo terlalu besar untuk disimpan dalam satu surat. Pecah file menjadi beberapa bagian.");
    const { letters } = await dataSource().getBankPromo();
    const rest = letters.filter((l) => l.id !== letter.id && l.source !== letter.source);
    await dataSource().saveBankPromo([letter, ...rest]);
    invalidate("bankpromo");
    await dataSource().audit({ nik: s.nik, action: "import.bankpromo", detail: `${letter.source}: ${letter.items.length} promo` }).catch(() => {});
    return NextResponse.json({ message: `Tersimpan: ${letter.items.length} promo dari ${letter.title}` });
  });
}

/** Admin: remove one letter (`?id=`). */
export async function DELETE(req: Request) {
  return handle(async () => {
    assertSameOrigin(req);
    const s = await requireAdmin();
    const id = new URL(req.url).searchParams.get("id") ?? "";
    const { letters } = await dataSource().getBankPromo();
    const left = letters.filter((l) => l.id !== id);
    if (left.length === letters.length) throw new BadRequest("Surat promo tidak ditemukan");
    await dataSource().saveBankPromo(left);
    invalidate("bankpromo");
    await dataSource().audit({ nik: s.nik, action: "delete.bankpromo", detail: id }).catch(() => {});
    return NextResponse.json({ message: "Dihapus" });
  });
}
