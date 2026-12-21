import { addDays } from "@/lib/domain/period";
import { isNonStock } from "@/lib/domain/nonStock";
import { LEDGER_COLS, type LedgerCol, type LedgerRow, type SohHistory } from "@/types/stockLedger";

export type MoveKind = LedgerCol;

export const COL_LABEL: Record<LedgerCol, string> = { masuk: "Stok masuk", sales: "Sales", keluar: "Keluar bukan sales" };
export const KIND_LABEL: Record<MoveKind, string> = { masuk: "Stok masuk (barang datang / transfer masuk)", sales: "Sales", keluar: "Keluar bukan sales (transfer / retur)" };

/** A Merchandise Report line: qty > 0 sold, qty < 0 returned by the customer. */
export interface SoldLine {
  date: string;
  article: string;
  description: string;
  qty: number;
  brand?: string;
}

/**
 * The Stock Ledger from the SOH imports and the sales. An SOH import dated D is the stock at the start
 * of D (= closing of D-1). Between two imports, each day's sales move the stock; what the sales do not
 * explain is booked on the day before the next import as "stok masuk" (goods received / transfer in)
 * or "keluar bukan sales" (transfer to another store, return to supplier, loss). After the last import
 * the sales of every day up to `today` are shown (no closing SOH yet). Before the first SOH the stock
 * is counted back from it with the sales only (`est`: goods received / transferred then are unknown).
 */
export function buildLedger(h: SohHistory, sold: SoldLine[], today: string): LedgerRow[] {
  const snaps = [...h.snapshots].sort((a, b) => a.date.localeCompare(b.date));
  if (!snaps.length) return [];
  const stock = new Set(snaps.flatMap((s) => Object.keys(s.qty)));
  // articles sold before the first SOH (sold out since) are stock too
  for (const l of sold) if (l.date < snaps[0].date && l.qty && !isNonStock({ article: l.article.trim().toUpperCase(), description: l.description, brand: l.brand })) stock.add(l.article.trim().toUpperCase());
  const sales = new Map<string, Map<string, number>>();
  const desc = new Map<string, string>();
  for (const l of sold) {
    const a = l.article.trim().toUpperCase();
    if (!stock.has(a) || !l.qty || isNonStock({ article: a, description: l.description, brand: l.brand })) continue;
    const m = sales.get(a) ?? sales.set(a, new Map()).get(a)!;
    m.set(l.date, (m.get(l.date) ?? 0) + l.qty);
    if (!desc.has(a)) desc.set(a, l.description);
  }
  const name = (a: string) => h.names[a]?.description || desc.get(a) || a;
  const out: LedgerRow[] = [];
  // before the first SOH: walk back from it, day by day, with the sales
  const first = snaps[0];
  for (const [a, m] of sales) {
    const days = [...m.keys()].filter((d) => d < first.date).sort().reverse();
    let close = first.qty[a] ?? 0;
    for (const d of days) {
      const q = m.get(d)!;
      out.push({ date: d, article: a, name: name(a), open: close + q, mv: { masuk: 0, sales: -q, keluar: 0 }, close, est: true });
      close += q;
    }
  }
  for (let i = 0; i < snaps.length; i++) {
    const s0 = snaps[i];
    const s1 = snaps[i + 1];
    const last = s1 ? addDays(s1.date, -1) : today;
    if (last < s0.date) continue;
    const days: string[] = [];
    for (let d = s0.date; d <= last; d = addDays(d, 1)) days.push(d);
    const arts = new Set([...Object.keys(s0.qty), ...(s1 ? Object.keys(s1.qty) : [])]);
    for (const [a, m] of sales) if ([...m.keys()].some((d) => d >= s0.date && d <= last)) arts.add(a);
    for (const a of arts) {
      let bal = s0.qty[a] ?? 0;
      const m = sales.get(a);
      let lastRow: LedgerRow | null = null;
      for (const d of days) {
        const q = m?.get(d);
        if (!q) continue;
        lastRow = { date: d, article: a, name: name(a), open: bal, mv: { masuk: 0, sales: -q, keluar: 0 }, close: bal - q };
        out.push(lastRow);
        bal -= q;
      }
      if (!s1) continue;
      const diff = (s1.qty[a] ?? 0) - bal;
      if (!diff) continue;
      const row: LedgerRow = lastRow && lastRow.date === last ? lastRow : { date: last, article: a, name: name(a), open: bal, mv: { masuk: 0, sales: 0, keluar: 0 }, close: bal };
      if (row !== lastRow) out.push(row);
      if (diff > 0) row.mv.masuk += diff;
      else row.mv.keluar += diff;
      row.close += diff;
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.article.localeCompare(b.article));
}

export interface Movement {
  date: string;
  article: string;
  name: string;
  col: LedgerCol;
  kind: MoveKind;
  qty: number;
  /** Stock of the article after this movement. */
  after: number;
  est?: boolean;
}

/** Ledger rows → one movement per non-zero column, with the running balance. Newest first. */
export function movements(rows: LedgerRow[]): Movement[] {
  const out: Movement[] = [];
  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date) || a.article.localeCompare(b.article));
  for (const r of sorted) {
    let bal = r.open;
    for (const c of LEDGER_COLS) {
      const q = r.mv[c];
      if (!q) continue;
      bal += q;
      out.push({ date: r.date, article: r.article, name: r.name, col: c, kind: c, qty: q, after: bal, ...(r.est ? { est: true } : {}) });
    }
  }
  return out.reverse();
}

/** Stock out that is not a sale (transfer to another store, return to supplier, loss). */
export const outNotSales = (m: Pick<Movement, "kind" | "qty">) => m.kind === "keluar" && m.qty < 0;

export interface LedgerSummary {
  articles: number;
  open: number;
  close: number;
  byKind: Record<MoveKind, number>;
  outNotSales: number;
}

/** Stock at the start (first row's opening per article) and end (last row's closing), and the net per kind. */
export function summarize(rows: LedgerRow[]): LedgerSummary {
  const first = new Map<string, LedgerRow>();
  const last = new Map<string, LedgerRow>();
  const byKind: Record<MoveKind, number> = { masuk: 0, sales: 0, keluar: 0 };
  for (const r of rows) {
    const f = first.get(r.article);
    if (!f || r.date < f.date) first.set(r.article, r);
    const l = last.get(r.article);
    if (!l || r.date >= l.date) last.set(r.article, r);
    for (const c of LEDGER_COLS) byKind[c] += r.mv[c];
  }
  return {
    articles: first.size,
    open: [...first.values()].reduce((a, r) => a + r.open, 0),
    close: [...last.values()].reduce((a, r) => a + r.close, 0),
    byKind,
    outNotSales: Math.abs(byKind.keluar),
  };
}

export interface ArticleSum {
  article: string;
  name: string;
  open: number;
  close: number;
  byKind: Record<MoveKind, number>;
  outNotSales: number;
}

/** Per article: opening, closing, net per kind — articles with stock out not from sales first. */
export function perArticle(rows: LedgerRow[]): ArticleSum[] {
  const by = new Map<string, LedgerRow[]>();
  for (const r of rows) (by.get(r.article) ?? by.set(r.article, []).get(r.article)!).push(r);
  return [...by.entries()]
    .map(([article, rs]) => {
      const s = summarize(rs);
      return { article, name: rs[0].name, open: s.open, close: s.close, byKind: s.byKind, outNotSales: s.outNotSales };
    })
    .sort((a, b) => b.outNotSales - a.outNotSales || a.byKind.sales - b.byKind.sales || a.name.localeCompare(b.name));
}

/** Rows in [from, to] whose article or name contains every search word. */
export function filterRows(rows: LedgerRow[], o: { from: string; to: string; q?: string; articles?: Set<string> | null }): LedgerRow[] {
  const words = (o.q ?? "").toUpperCase().split(/\s+/).filter(Boolean);
  return rows.filter((r) => {
    if (r.date < o.from || r.date > o.to) return false;
    if (o.articles && !o.articles.has(r.article)) return false;
    if (!words.length) return true;
    const hay = `${r.article} ${r.name}`.toUpperCase();
    return words.every((w) => hay.includes(w));
  });
}

/** Store category of an article: the SOH category, else the brand from the article prefix. */
export function categoryOf(article: string, soh: Map<string, string>): string {
  const c = soh.get(article);
  if (c) return c;
  const p = article.slice(0, 3);
  return ({ APP: "Apple", SSU: "Samsung", XMI: "Xiaomi", OPP: "Oppo", MRL: "Motorola", HWI: "Huawei", IFX: "Infinix", VIV: "Vivo", RLM: "Realme" } as Record<string, string>)[p] ?? "Lainnya";
}
