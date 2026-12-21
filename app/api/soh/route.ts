import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/session";
import { BadRequest, assertSameOrigin, handle, jsonBody } from "@/lib/http";
import { dataSource } from "@/lib/repositories";
import { invalidate } from "@/lib/cache";
import type { SohItem } from "@/types/soh";
import { getAccPriceList } from "@/lib/accPrice";
import { accRows } from "@/lib/domain/accPrice";
import { assignNewBrands } from "@/lib/soPic";
import { SOH_HISTORY_KEEP } from "@/lib/stockLedger";
import { appConfig } from "@/config/app";
import { todayIn } from "@/lib/domain/period";

const MAX_ITEMS = 5_000;
const str = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Admin: replace the stored Stock On Hand with the articles parsed from the SOH PDF or Stock Position Report Excel. */
export async function POST(req: Request) {
  return handle(async () => {
    assertSameOrigin(req);
    const s = await requireAdmin();
    const b = await jsonBody<{ date?: unknown; source?: unknown; items?: unknown }>(req);
    const date = b.date == null || b.date === "" ? null : String(b.date);
    if (date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequest("Tanggal harus YYYY-MM-DD");
    if (!Array.isArray(b.items) || !b.items.length || b.items.length > MAX_ITEMS) throw new BadRequest("Data SOH kosong atau tidak valid");
    const items: SohItem[] = b.items.map((r: Record<string, unknown>) => {
      const item = { category: str(r?.category, 60), article: str(r?.article, 60), description: str(r?.description, 200), qty: Number(r?.qty) };
      if (!item.category || !item.article || !Number.isInteger(item.qty)) throw new BadRequest(`Baris SOH tidak valid: ${item.article || "(tanpa artikel)"}`);
      // unit price from the Excel report (AirPods price); optional
      const price = Number(r?.price);
      const out: SohItem = Number.isFinite(price) && price > 0 && price < 1e11 ? { ...item, price: Math.round(price) } : item;
      // barcodes from the Excel report (Scan Harga); optional
      if (Array.isArray(r?.barcodes)) {
        const bc = (r.barcodes as unknown[]).map((x) => String(x ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "")).filter((x) => x.length >= 6 && x.length <= 32).slice(0, 5);
        if (bc.length) out.barcodes = bc;
      }
      return out;
    });
    const categories = [...new Set(items.map((x) => x.category))];
    await dataSource().saveSoh({ date, categories, items, source: str(b.source, 200) }, s.nik);
    // every import is also kept per date: the Stock Ledger compares consecutive SOH with the sales
    let histNote = "";
    try {
      await dataSource().saveSohHistory(date ?? todayIn(appConfig().timeZone), items, SOH_HISTORY_KEEP);
    } catch (e) {
      histNote = ` · riwayat Stock Ledger gagal disimpan: ${(e as Error).message}`;
    }
    const qty = items.reduce((a, x) => a + x.qty, 0);
    await dataSource().audit({ nik: s.nik, action: "import.soh", detail: `${date ?? "-"}: ${items.length} artikel, qty ${qty}` }).catch(() => {});
    invalidate("soh:");
    // new accessories brands in stock → straight to a stock opname PIC (the one with the fewest pcs)
    let picNote = "";
    try {
      const acc = await getAccPriceList();
      const fresh = await assignNewBrands(accRows(acc?.items ?? [], items), s.nik);
      const n = Object.entries(fresh);
      if (n.length) picNote = ` · brand aksesoris baru: ${n.map(([b, p]) => `${b} → ${p}`).join(", ")}`;
    } catch {
      // the SOH is saved; the PIC setup is a convenience
    }
    return NextResponse.json({ ok: true, message: `${items.length} artikel · ${categories.length} kategori · total qty ${qty}${picNote}${histNote}` });
  });
}
