import type { PdfText } from "@/lib/parsers/soh";
import { LEDGER_COLS, type LedgerCol, type LedgerRow } from "@/types/stockLedger";

export interface StockLedgerParse {
  from: string | null;
  to: string | null;
  rows: LedgerRow[];
  warnings: string[];
}

const iso = (d: string) => {
  const m = d.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};
const NUM = /^-?\d[\d.,]*$/;
const num = (s: string) => Number(s.replace(/[.,](?=\d{3}\b)/g, "").replace(",", "."));

/** Text runs of one page → lines (top to bottom), each line's runs left to right. */
function lines(texts: PdfText[]): string[] {
  const pages = new Map<number, PdfText[]>();
  for (const t of texts) if (t.str.trim()) (pages.get(t.page) ?? pages.set(t.page, []).get(t.page)!).push(t);
  const out: string[] = [];
  for (const p of [...pages.keys()].sort((a, b) => a - b)) {
    const runs = pages.get(p)!.sort((a, b) => b.y - a.y || a.x - b.x);
    const rows: PdfText[][] = [];
    for (const r of runs) {
      const last = rows[rows.length - 1];
      if (last && Math.abs(last[0].y - r.y) <= 2.5) last.push(r);
      else rows.push([r]);
    }
    for (const row of rows) out.push(row.sort((a, b) => a.x - b.x).map((r) => r.str.trim()).join(" ").replace(/\s+/g, " ").trim());
  }
  return out;
}

/**
 * "Stock Ledger Report" PDF (MAP retail system): per date, per article, one row per lot with the
 * opening stock, 15 movement columns (Stock Recd DO … ICC Reversal) and the closing balance.
 * Works for one brand or for all articles; the period is read from the title.
 */
export function parseStockLedgerPdf(texts: PdfText[]): StockLedgerParse {
  const warnings: string[] = [];
  const rows: LedgerRow[] = [];
  let from: string | null = null;
  let to: string | null = null;
  let date: string | null = null;
  let item: { article: string; name: string } | null = null;
  for (const line of lines(texts)) {
    const period = line.match(/For The Period (\d{2}-\d{2}-\d{4}) To (\d{2}-\d{2}-\d{4})/i);
    if (period) {
      from ??= iso(period[1]);
      to ??= iso(period[2]);
      continue;
    }
    if (/^Total For\b/i.test(line) || /^Page\s*:/i.test(line)) continue;
    const d = iso(line);
    if (d) {
      date = d;
      item = null;
      continue;
    }
    const tokens = line.split(" ");
    const tail = tokens.slice(-17);
    if (tokens.length >= 18 && tail.every((t) => NUM.test(t)) && !NUM.test(tokens[0])) {
      if (!date || !item) {
        warnings.push(`Baris tanpa tanggal/artikel dilewati: ${line.slice(0, 60)}`);
        continue;
      }
      const n = tail.map(num);
      const mv = {} as Record<LedgerCol, number>;
      LEDGER_COLS.forEach((c, i) => (mv[c] = n[i + 1]));
      const row: LedgerRow = { date, article: item.article, name: item.name, lot: tokens.slice(0, -17).join(" "), open: n[0], mv, close: n[16] };
      const sum = n[0] + n.slice(1, 16).reduce((a, x) => a + x, 0);
      if (sum !== n[16]) warnings.push(`${date} ${item.article}: stok awal + pergerakan (${sum}) ≠ saldo akhir (${n[16]})`);
      rows.push(row);
      continue;
    }
    const it = line.match(/^(\S+)\s+\/\s+(.+)$/);
    if (it && date && !/Item No/i.test(line) && /\d/.test(it[1])) item = { article: it[1].toUpperCase(), name: it[2].trim() };
  }
  if (!rows.length) warnings.push("Tidak ada baris pergerakan stok yang terbaca. Pastikan file adalah Stock Ledger Report.");
  return { from, to, rows, warnings };
}
