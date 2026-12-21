import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/session";
import { BadRequest, assertSameOrigin, handle, jsonBody } from "@/lib/http";
import { dataSource } from "@/lib/repositories";
import { invalidate } from "@/lib/cache";
import { mergeLedger } from "@/lib/domain/stockLedger";
import { LEDGER_COLS, type LedgerCol, type LedgerRow } from "@/types/stockLedger";

export const maxDuration = 60;

const MAX_ROWS = 30_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const str = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const int = (v: unknown) => {
  const n = Number(v);
  if (!Number.isInteger(n) || Math.abs(n) > 1e7) throw new BadRequest("Angka stok tidak valid");
  return n;
};

/** Admin: add a Stock Ledger Report (parsed in the browser); it replaces the stored rows of its period for its articles. */
export async function POST(req: Request) {
  return handle(async () => {
    assertSameOrigin(req);
    const s = await requireAdmin();
    const b = await jsonBody<{ from?: unknown; to?: unknown; rows?: unknown; source?: unknown }>(req);
    if (!Array.isArray(b.rows) || !b.rows.length || b.rows.length > MAX_ROWS) throw new BadRequest("Data stock ledger kosong atau terlalu besar");
    const rows: LedgerRow[] = b.rows.map((r: Record<string, unknown>) => {
      const date = str(r?.date, 10);
      const article = str(r?.article, 60).toUpperCase();
      if (!DATE.test(date) || !article) throw new BadRequest(`Baris tidak valid: ${article || "(tanpa artikel)"}`);
      const m = (r?.mv ?? {}) as Record<string, unknown>;
      const mv = {} as Record<LedgerCol, number>;
      for (const c of LEDGER_COLS) mv[c] = int(m[c] ?? 0);
      return { date, article, name: str(r?.name, 200), lot: str(r?.lot, 30), open: int(r?.open), mv, close: int(r?.close) };
    });
    const dates = rows.map((x) => x.date).sort();
    // the report period, widened to every row it holds
    const from = DATE.test(String(b.from)) && String(b.from) < dates[0] ? String(b.from) : dates[0];
    const to = DATE.test(String(b.to)) && String(b.to) > dates[dates.length - 1] ? String(b.to) : dates[dates.length - 1];
    const old = (await dataSource().getStockLedger())?.rows ?? [];
    const all = mergeLedger(old, rows, from, to);
    if (all.length > 200_000) throw new BadRequest("Data stock ledger tersimpan terlalu besar");
    await dataSource().saveStockLedger(all, s.nik);
    const arts = new Set(rows.map((x) => x.article)).size;
    await dataSource().audit({ nik: s.nik, action: "import.stockledger", detail: `${from}–${to}: ${rows.length} baris, ${arts} artikel (${str(b.source, 120)})` }).catch(() => {});
    invalidate("stockledger:");
    return NextResponse.json({ ok: true, message: `${rows.length} baris · ${arts} artikel · periode ${from} s/d ${to} · total tersimpan ${all.length} baris` });
  });
}
