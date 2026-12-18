import type { BankPromoItem, BankPromoLetter, BankTier } from "@/types/bankPromo";

/**
 * "Format Promo Dashboard": a plain Excel layout for program letters that the browser reads
 * WITHOUT the AI (instant, no quota). Sheet "Promo": one row per tier; rows with the same
 * Jenis + Bank/Provider + Nama Promo + Tenor directly below each other are one promo line. Sheet "S&K": one term per row.
 */
export const TEMPLATE_HEADER = [
  "Program", "Kategori", "Brand", "Jenis", "Bank / Provider", "Nama Promo", "Min Transaksi", "Maks Transaksi", "Potongan",
  "Tenor", "Skema", "Produk", "Kode", "Catatan", "Mulai", "Selesai",
] as const;
export const TEMPLATE_SHEET = "Promo";
export const TERMS_SHEET = "S&K";

const key = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^a-z]/g, "");
const txt = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
const num = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[^\d]/g, ""));
  return Number.isFinite(n) && String(v).replace(/[^\d]/g, "") !== "" ? Math.round(n) : null;
};
const pad = (n: number) => String(n).padStart(2, "0");
/** Excel date serial, Date, "2026-12-07", "07/12/2026" or "7-12-2026" → ISO date; "" when unreadable. */
export function isoDate(v: unknown): string {
  if (v instanceof Date && !isNaN(+v)) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  if (typeof v === "number" && v > 20000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  const s = txt(v);
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (m) return `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${pad(+m[2])}-${pad(+m[1])}`;
  return "";
}

/** Index of the header row of the template in a sheet, or -1 when the sheet is not the template. */
export function templateHeaderRow(rows: unknown[][]): number {
  return rows.slice(0, 10).findIndex((r) => {
    const k = (r ?? []).map(key);
    return k.includes("bankprovider") && k.includes("potongan") && k.includes("namapromo");
  });
}

/** Sheet name → rows (SheetJS `header: 1`). */
export type Grids = Record<string, unknown[][]>;

/** True when the workbook is in the "Format Promo Dashboard" layout. */
export const isTemplate = (grids: Grids) => Object.values(grids).some((g) => templateHeaderRow(g) >= 0);

/** Read the template into the same raw shape the AI returns (then `cleanLetter` validates it). */
export function parseTemplate(grids: Grids, fileName: string): Record<string, unknown> {
  const name = Object.keys(grids).find((n) => templateHeaderRow(grids[n]) >= 0);
  if (!name) throw new Error("Sheet Promo dengan kolom Format Promo Dashboard tidak ditemukan");
  const rows = grids[name];
  const h = templateHeaderRow(rows);
  const head = rows[h].map(key);
  const col = (label: string) => head.indexOf(key(label));
  const c = Object.fromEntries(TEMPLATE_HEADER.map((l) => [l, col(l)])) as Record<(typeof TEMPLATE_HEADER)[number], number>;
  const at = (r: unknown[], l: (typeof TEMPLATE_HEADER)[number]) => (c[l] >= 0 ? r[c[l]] : undefined);

  let title = "";
  let category = "";
  let brand = "";
  const order: string[] = [];
  type Row = BankPromoItem & { _from: string[]; _to: string[] };
  const items = new Map<string, Row>();
  let lastKey = "";
  let lastItem: Row | undefined;
  for (const r of rows.slice(h + 1)) {
    if (!r || !r.some((v) => txt(v))) continue;
    title ||= txt(at(r, "Program"));
    category ||= txt(at(r, "Kategori")).toLowerCase();
    brand ||= txt(at(r, "Brand"));
    const provider = txt(at(r, "Bank / Provider"));
    const pname = txt(at(r, "Nama Promo"));
    if (!provider) continue;
    const kind = /bnpl|paylater|nbfi|pembiayaan/i.test(txt(at(r, "Jenis"))) ? "bnpl" : "bank";
    const tenor = txt(at(r, "Tenor"));
    // consecutive tier rows of the same promo form one line; every other row is its own line
    const k = [kind, provider, pname, tenor].join("|").toLowerCase();
    const tier = num(at(r, "Potongan")) != null;
    let it = tier && k === lastKey && lastItem?.tiers.length ? lastItem : undefined;
    if (!it) {
      it = { id: "", kind, provider, name: pname, scheme: "", tenor, tiers: [], minTrx: null, products: "", codes: [], ranges: [], notes: [], _from: [], _to: [] };
      const id = `${order.length}`;
      items.set(id, it);
      order.push(id);
    }
    lastKey = k;
    lastItem = it;
    it.scheme ||= txt(at(r, "Skema"));
    it.products ||= txt(at(r, "Produk"));
    for (const code of txt(at(r, "Kode")).split(/[,;/\s]+/)) if (code && !it.codes.includes(code.toUpperCase())) it.codes.push(code.toUpperCase());
    const note = txt(at(r, "Catatan"));
    if (note && !it.notes.includes(note)) it.notes.push(note);
    const from = isoDate(at(r, "Mulai"));
    const to = isoDate(at(r, "Selesai"));
    if (from && to) { it._from.push(from); it._to.push(to); }
    const min = num(at(r, "Min Transaksi"));
    const max = num(at(r, "Maks Transaksi"));
    const value = num(at(r, "Potongan"));
    if (value) it.tiers.push({ min: min ?? 0, max, value } as BankTier);
    else if (min != null) it.minTrx = it.minTrx == null ? min : Math.min(it.minTrx, min);
  }
  const list = order.map((k) => items.get(k)!).map(({ _from, _to, ...it }) => ({
    ...it,
    ranges: _from.length ? [{ from: [..._from].sort()[0], to: [..._to].sort().reverse()[0] }] : [],
  }));
  // the program period follows the bank lines (BNPL lines often run all year)
  const main = list.some((i) => i.kind === "bank" && i.ranges.length) ? list.filter((i) => i.kind === "bank") : list;
  const allFrom = main.flatMap((i) => i.ranges.map((r) => r.from)).sort();
  const allTo = main.flatMap((i) => i.ranges.map((r) => r.to)).sort();
  const termsSheet = Object.keys(grids).find((n) => key(n) === key(TERMS_SHEET) || /syarat|ketentuan/i.test(n));
  const terms = termsSheet ? grids[termsSheet].map((r) => txt(r?.[0])).filter((t) => t && !/^(s&k|syarat)/i.test(t)) : [];
  return {
    title: title || fileName.replace(/\.[a-z0-9]+$/i, "").replace(/^program letter\s*-?\s*/i, ""),
    category: ["bank", "android", "apple", "po"].includes(category) ? category : undefined,
    brand,
    ranges: allFrom.length ? [{ from: allFrom[0], to: allTo[allTo.length - 1] }] : [],
    terms,
    items: list,
  };
}

const CAT_NAME = { bank: "Bank", android: "Android", apple: "Apple", po: "PO" } as const;

/** A stored letter → template rows (header first) + terms, for "Download Excel" and editing. */
export function letterToTemplate(l: Pick<BankPromoLetter, "title" | "category" | "brand" | "terms" | "items">): { rows: (string | number)[][]; terms: string[][] } {
  const rows: (string | number)[][] = [[...TEMPLATE_HEADER]];
  for (const it of l.items) {
    const r = it.ranges[0];
    const base = (min: number | "", max: number | "", value: number | "") => [
      l.title, CAT_NAME[l.category ?? "bank"], l.brand ?? "", it.kind === "bnpl" ? "BNPL" : "Bank", it.provider, it.name, min, max, value,
      it.tenor, it.scheme, it.products, it.codes.join(", "), it.notes.join(" · "), r?.from ?? "", r?.to ?? "",
    ];
    if (it.tiers.length) for (const t of it.tiers) rows.push(base(t.min, t.max ?? "", t.value));
    else rows.push(base(it.minTrx ?? "", "", ""));
  }
  return { rows, terms: [["Syarat & Ketentuan"], ...l.terms.map((t) => [t])] };
}
