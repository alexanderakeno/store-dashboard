import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/auth/session";
import { BadRequest, assertSameOrigin, handle, jsonBody } from "@/lib/http";
import { invalidate } from "@/lib/cache";
import { dataSource } from "@/lib/repositories";
import { cleanLetter } from "@/lib/domain/bankPromo";
import type { BankPromoLetter } from "@/types/bankPromo";

/** One letter is one sheet cell (max 50.000 characters). */
const CELL_MAX = 48_000;
/** Deleted / replaced letters kept as backup (newest first). */
const TRASH_MAX = 15;

const baseId = (id: string) => id.replace(/~\d+$/, "");
/** A letter moved to the trash keeps its content under a unique id. */
const toTrash = (l: BankPromoLetter, now: string): BankPromoLetter => ({ ...l, id: `${baseId(l.id)}~${Date.now()}${Math.floor(Math.random() * 100)}`, deletedAt: now });
const keep = (letters: BankPromoLetter[]) => {
  const live = letters.filter((l) => !l.deletedAt || l.raw != null);
  const trash = letters.filter((l) => l.deletedAt && l.raw == null).sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt))).slice(0, TRASH_MAX);
  return [...live, ...trash];
};

/**
 * Admin: save a checked letter, or restore one from the trash (`{ restore: id }`).
 * A letter with the same program (id) is replaced; the old version goes to the trash, never lost.
 * Other letters are never touched (a different file with the same file name no longer replaces anything).
 */
export async function POST(req: Request) {
  return handle(async () => {
    assertSameOrigin(req);
    const s = await requireOwner();
    const b = await jsonBody<{ letter?: unknown; source?: unknown; restore?: unknown; move?: { id?: unknown; category?: unknown; brand?: unknown } }>(req);
    const { letters } = await dataSource().getBankPromo();
    const now = new Date().toISOString();

    // change where an uploaded letter is shown (Bank / Android / Apple) without uploading it again
    if (b.move && typeof b.move.id === "string") {
      const cat = String(b.move.category ?? "");
      if (!["bank", "android", "apple", "po"].includes(cat)) throw new BadRequest("Kategori harus Bank, Android, Apple, atau PO");
      const hit = letters.find((l) => l.id === b.move!.id && !l.deletedAt);
      if (!hit) throw new BadRequest("Program letter tidak ditemukan");
      const brand = cat === "bank" ? "" : String(b.move.brand ?? hit.brand ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
      await dataSource().saveBankPromo(letters.map((l) => (l === hit ? { ...l, category: cat as BankPromoLetter["category"], brand } : l)));
      invalidate("bankpromo");
      await dataSource().audit({ nik: s.nik, action: "move.bankpromo", detail: `${hit.id} → ${cat}${brand ? ` (${brand})` : ""}` }).catch(() => {});
      return NextResponse.json({ message: `${hit.title} dipindah ke Promo ${cat === "bank" ? "Bank" : cat === "android" ? "Android" : cat === "po" ? "PO" : "Apple"}` });
    }

    if (typeof b.restore === "string") {
      const old = letters.find((l) => l.id === b.restore && l.deletedAt);
      if (!old) throw new BadRequest("Cadangan promo tidak ditemukan");
      const id = baseId(old.id);
      const back: BankPromoLetter = { ...old, id, deletedAt: undefined };
      const rest = letters.filter((l) => l !== old).map((l) => (l.id === id && !l.deletedAt ? toTrash(l, now) : l));
      await dataSource().saveBankPromo(keep([back, ...rest]));
      invalidate("bankpromo");
      await dataSource().audit({ nik: s.nik, action: "restore.bankpromo", detail: id }).catch(() => {});
      return NextResponse.json({ message: `Dipulihkan: ${back.title}` });
    }

    const clean = cleanLetter(b.letter, String((b.letter as { source?: unknown })?.source ?? b.source ?? ""));
    if (!clean.items.length) throw new BadRequest("Tidak ada promo untuk disimpan");
    const letter: BankPromoLetter = { ...clean, updatedAt: now, updatedBy: s.nik };
    if (JSON.stringify(letter).length > CELL_MAX) throw new BadRequest("Promo terlalu besar untuk disimpan dalam satu surat. Pecah file menjadi beberapa bagian.");
    const replaced = letters.find((l) => l.id === letter.id && !l.deletedAt);
    const rest = letters.filter((l) => l !== replaced);
    await dataSource().saveBankPromo(keep([letter, ...rest, ...(replaced ? [toTrash(replaced, now)] : [])]));
    invalidate("bankpromo");
    await dataSource().audit({ nik: s.nik, action: "import.bankpromo", detail: `${letter.source}: ${letter.items.length} promo${replaced ? ` (ganti ${replaced.title})` : ""}` }).catch(() => {});
    return NextResponse.json({ message: `Tersimpan: ${letter.items.length} promo dari ${letter.title}${replaced ? " (versi lama disimpan sebagai cadangan)" : ""}` });
  });
}

/** Admin: delete one letter (`?id=`): it moves to the trash and can be restored. */
export async function DELETE(req: Request) {
  return handle(async () => {
    assertSameOrigin(req);
    const s = await requireOwner();
    const id = new URL(req.url).searchParams.get("id") ?? "";
    const { letters } = await dataSource().getBankPromo();
    const hit = letters.find((l) => l.id === id && !l.deletedAt);
    if (!hit) throw new BadRequest("Surat promo tidak ditemukan");
    await dataSource().saveBankPromo(keep(letters.map((l) => (l === hit ? toTrash(l, new Date().toISOString()) : l))));
    invalidate("bankpromo");
    await dataSource().audit({ nik: s.nik, action: "delete.bankpromo", detail: id }).catch(() => {});
    return NextResponse.json({ message: "Dipindah ke cadangan" });
  });
}
