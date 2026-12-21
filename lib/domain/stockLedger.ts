import { LEDGER_COLS, type LedgerCol, type LedgerRow } from "@/types/stockLedger";

/** What a movement column means for the store. */
export type MoveKind = "sales" | "terima" | "transfer" | "retur" | "take" | "lain";

export const COL_LABEL: Record<LedgerCol, string> = {
  recdDo: "Terima DO",
  recdPo: "Terima PO",
  take: "Stock Take",
  transfer: "Stock Transfer",
  issued: "Stock Issued",
  received: "Stock Received",
  sales: "Sales",
  return: "Retur Sales",
  purchRec: "Purchase Receipt",
  purchRet: "Retur Supplier",
  locTransfer: "Pindah Lokasi",
  billCancel: "Bill Cancel",
  buyBack: "Buy Back",
  icc: "ICC",
  iccRev: "ICC Reversal",
};

export const COL_KIND: Record<LedgerCol, MoveKind> = {
  recdDo: "terima",
  recdPo: "terima",
  received: "terima",
  purchRec: "terima",
  sales: "sales",
  return: "sales",
  billCancel: "sales",
  transfer: "transfer",
  issued: "transfer",
  locTransfer: "transfer",
  purchRet: "retur",
  take: "take",
  buyBack: "lain",
  icc: "lain",
  iccRev: "lain",
};

export const KIND_LABEL: Record<MoveKind, string> = {
  sales: "Sales",
  terima: "Barang masuk",
  transfer: "Transfer",
  retur: "Retur supplier",
  take: "Stock take",
  lain: "Lainnya",
};

export interface Movement {
  date: string;
  article: string;
  name: string;
  col: LedgerCol;
  kind: MoveKind;
  qty: number;
  /** Stock of the article after this movement. */
  after: number;
}

/** Ledger rows → one movement per non-zero column, the running balance per article. Newest first. */
export function movements(rows: LedgerRow[]): Movement[] {
  const out: Movement[] = [];
  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date) || a.article.localeCompare(b.article) || a.lot.localeCompare(b.lot));
  for (const r of sorted) {
    let bal = r.open;
    for (const c of LEDGER_COLS) {
      const q = r.mv[c];
      if (!q) continue;
      bal += q;
      out.push({ date: r.date, article: r.article, name: r.name, col: c, kind: COL_KIND[c], qty: q, after: bal });
    }
  }
  return out.reverse();
}

/** Stock out that is not a sale (transfer to another store, return to supplier, stock take loss, …). */
export const outNotSales = (m: Pick<Movement, "kind" | "qty">) => m.qty < 0 && m.kind !== "sales";

export interface LedgerSummary {
  articles: number;
  open: number;
  close: number;
  byKind: Record<MoveKind, number>;
  /** Pcs out without a sale. */
  outNotSales: number;
}

/** Stock at the start (first row's opening per article) and end (last row's closing) of the rows, and the net per kind. */
export function summarize(rows: LedgerRow[]): LedgerSummary {
  const first = new Map<string, LedgerRow>();
  const last = new Map<string, LedgerRow>();
  const byKind: Record<MoveKind, number> = { sales: 0, terima: 0, transfer: 0, retur: 0, take: 0, lain: 0 };
  let ns = 0;
  for (const r of rows) {
    const k = `${r.article}|${r.lot}`;
    const f = first.get(k);
    if (!f || r.date < f.date) first.set(k, r);
    const l = last.get(k);
    if (!l || r.date > l.date) last.set(k, r);
    for (const c of LEDGER_COLS) {
      const q = r.mv[c];
      if (!q) continue;
      byKind[COL_KIND[c]] += q;
      if (outNotSales({ kind: COL_KIND[c], qty: q })) ns += -q;
    }
  }
  return {
    articles: new Set(rows.map((r) => r.article)).size,
    open: [...first.values()].reduce((a, r) => a + r.open, 0),
    close: [...last.values()].reduce((a, r) => a + r.close, 0),
    byKind,
    outNotSales: ns,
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

/**
 * An import replaces what is stored for its period, for the articles it lists (a report of one brand
 * leaves the other brands alone). Rows outside the period are kept.
 */
export function mergeLedger(old: LedgerRow[], fresh: LedgerRow[], from: string, to: string): LedgerRow[] {
  const arts = new Set(fresh.map((r) => r.article));
  const keep = old.filter((r) => r.date < from || r.date > to || !arts.has(r.article));
  return [...keep, ...fresh].sort((a, b) => a.date.localeCompare(b.date) || a.article.localeCompare(b.article) || a.lot.localeCompare(b.lot));
}

/** Rows in [from, to] whose article or name contains the search text. */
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
