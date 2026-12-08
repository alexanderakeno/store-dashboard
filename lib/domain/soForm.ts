/**
 * Manual stock opname form (accessories): one printable sheet per brand with the system qty,
 * an empty "Qty Fisik" column to count into and the difference as a formula. Pure.
 */
import type { AccRow } from "./accPrice";
import { XS, sheetNames, type XCell, type XSheet, type XStyle } from "@/lib/xlsx/write";

/** VAS / insurance "brands" that are not counted on the shelf. */
const NOT_COUNTED = /^(qoala|koala)\b/i;

export const brandKey = (b: string) => b.trim().toUpperCase().replace(/\s+/g, " ");

export interface SoBrand {
  brand: string;
  pic: string;
  articles: number;
  qty: number;
}

/** In-stock articles that are counted (no Qoala / Koala). */
export const soRows = (rows: AccRow[]) => rows.filter((r) => (r.qty ?? 0) > 0 && !NOT_COUNTED.test(r.brand.trim()));

/** Brands with stock, most units first, with their PIC from tab `PIC ACC` (by brand, case-insensitive). */
export function soBrands(rows: AccRow[], pic: Record<string, string> | null | undefined): SoBrand[] {
  const by = new Map<string, SoBrand>();
  for (const r of soRows(rows)) {
    const k = brandKey(r.brand);
    const b = by.get(k) ?? by.set(k, { brand: r.brand.trim(), pic: pic?.[k] ?? "", articles: 0, qty: 0 }).get(k)!;
    b.articles++;
    b.qty += r.qty ?? 0;
  }
  return [...by.values()].sort((a, b) => b.qty - a.qty || a.brand.localeCompare(b.brand));
}

export interface SoFormMeta {
  store: string;
  /** SOH date (dd/mm/yyyy) and print time shown on the form. */
  sohDate: string;
  printed: string;
}

export interface SoFormPick {
  brand?: string;
  pic?: string;
}

const COLS = [5, 15, 46, 12, 13, 10, 10, 10, 22];
const HEAD = ["No", "Article", "Description", "Kategori", "Harga", "Qty Sistem", "Qty Fisik", "Selisih", "Keterangan"];
const FIRST = 6; // first data row (1-based)

function brandSheet(name: string, b: SoBrand, items: AccRow[], meta: SoFormMeta): { sheet: XSheet; totalRow: number; lastRow: number } {
  const rows: XCell[][] = [];
  const style: Array<XStyle | undefined> = [];
  const push = (r: XCell[], s?: XStyle) => {
    rows.push(r);
    style.push(s);
  };
  push([{ v: "FORM STOCK OPNAME FISIK — AKSESORIS", s: XS.title }]);
  push([{ v: `Brand: ${b.brand}`, s: XS.bold }, null, { v: `PIC: ${b.pic || "______________________"}`, s: XS.bold }]);
  push([{ v: `${meta.store} · Qty Sistem = SOH per ${meta.sohDate} · ${b.articles} artikel · ${b.qty} pcs · dicetak ${meta.printed}`, s: XS.info }]);
  push(["Tanggal SO: ______________     Jam mulai: ________     Jam selesai: ________"]);
  push(HEAD, XS.header);
  items.forEach((r, i) => {
    const n = FIRST + i;
    push([
      { v: i + 1, s: XS.num },
      r.article,
      r.description,
      r.category,
      r.price != null ? { v: r.price, s: XS.num } : { v: "", s: XS.num },
      { v: r.qty ?? 0, s: XS.num },
      { v: "", s: XS.input },
      { f: `IF(G${n}="","",G${n}-F${n})`, s: XS.num },
      { v: "", s: XS.inputText },
    ], XS.text);
  });
  const last = FIRST + items.length - 1;
  const total = last + 1;
  push([
    { v: "", s: XS.totalText },
    { v: "TOTAL", s: XS.totalText },
    { v: `${items.length} artikel`, s: XS.totalText },
    { v: "", s: XS.totalText },
    { v: "", s: XS.totalText },
    { f: `SUM(F${FIRST}:F${last})`, s: XS.totalNum },
    { f: `IF(COUNT(G${FIRST}:G${last})=0,"",SUM(G${FIRST}:G${last}))`, s: XS.totalNum },
    { f: `IF(COUNT(G${FIRST}:G${last})=0,"",SUM(H${FIRST}:H${last}))`, s: XS.totalNum },
    { f: `COUNT(G${FIRST}:G${last})&" / ${items.length} dihitung"`, s: XS.totalText },
  ]);
  push([]);
  push([{ v: "Selisih = Qty Fisik − Qty Sistem (minus = kurang, plus = lebih); total selisih hanya dari artikel yang sudah dihitung. Artikel di rak yang tidak ada di daftar: tulis di Keterangan.", s: XS.info }]);
  push([]);
  push([null, { v: "Dihitung oleh (PIC)", s: XS.bold }, null, null, { v: "Diperiksa (SPV / SM)", s: XS.bold }]);
  push([]);
  push([]);
  push([]);
  push([null, `Nama: ${b.pic || "____________________"}`, null, null, "Nama: ____________________"]);
  push([null, "TTD:  ____________________", null, null, "TTD:  ____________________"]);
  const merges = [`A1:I1`, `A3:I3`, `A4:I4`, `A${total + 2}:I${total + 2}`];
  return { sheet: { name, cols: COLS, rows, rowStyle: style, merges, freezeRow: FIRST, filterRow: FIRST - 1 }, totalRow: total, lastRow: last };
}

/**
 * The workbook for one brand, one PIC's brands, or all brands (then a "Ringkasan" sheet first
 * that follows the counted totals of every brand sheet).
 */
export function soFormWorkbook(rows: AccRow[], pic: Record<string, string> | null | undefined, meta: SoFormMeta, pick: SoFormPick): { sheets: XSheet[]; brands: SoBrand[]; title: string } {
  const all = soBrands(rows, pic);
  const brands = pick.brand
    ? all.filter((b) => brandKey(b.brand) === brandKey(pick.brand!))
    : pick.pic
      ? all.filter((b) => brandKey(b.pic) === brandKey(pick.pic!))
      : all;
  const title = pick.brand ? brands[0]?.brand ?? pick.brand : pick.pic ? `PIC ${pick.pic}` : "Semua Brand";
  if (!brands.length) return { sheets: [], brands, title };

  const byBrand = new Map<string, AccRow[]>();
  for (const r of soRows(rows)) (byBrand.get(brandKey(r.brand)) ?? byBrand.set(brandKey(r.brand), []).get(brandKey(r.brand))!).push(r);
  const withSummary = brands.length > 1;
  const names = sheetNames([...(withSummary ? ["Ringkasan"] : []), ...brands.map((b) => b.brand)]);
  const brandNames = withSummary ? names.slice(1) : names;

  const built = brands.map((b, i) => {
    const items = (byBrand.get(brandKey(b.brand)) ?? []).sort((p, q) => p.category.localeCompare(q.category) || p.description.localeCompare(q.description) || p.article.localeCompare(q.article));
    return { b, name: brandNames[i], ...brandSheet(brandNames[i], b, items, meta) };
  });
  const sheets = built.map((x) => x.sheet);
  if (!withSummary) return { sheets, brands, title };

  const ref = (n: string) => `'${n.replace(/'/g, "''")}'`;
  const rowsS: XCell[][] = [];
  const st: Array<XStyle | undefined> = [];
  const push = (r: XCell[], s?: XStyle) => {
    rowsS.push(r);
    st.push(s);
  };
  push([{ v: `STOCK OPNAME AKSESORIS — ${title.toUpperCase()}`, s: XS.title }]);
  push([{ v: `${meta.store} · Qty Sistem = SOH per ${meta.sohDate} · dicetak ${meta.printed}`, s: XS.info }]);
  push([{ v: "Isi Qty Fisik di sheet per brand — ringkasan ini ikut terhitung otomatis.", s: XS.info }]);
  push([]);
  push(["No", "Brand", "PIC", "Artikel", "Qty Sistem", "Qty Fisik", "Selisih", "Artikel Dihitung", "Progress"], XS.header);
  const first = 6;
  built.forEach((x, i) => {
    const n = first + i;
    const s = ref(x.name);
    push([
      { v: i + 1, s: XS.num },
      x.b.brand,
      x.b.pic,
      { v: x.b.articles, s: XS.num },
      { v: x.b.qty, s: XS.num },
      { f: `${s}!G${x.totalRow}`, s: XS.num },
      { f: `${s}!H${x.totalRow}`, s: XS.num },
      { f: `COUNT(${s}!G${FIRST}:G${x.lastRow})`, s: XS.num },
      { f: `TEXT(H${n}/D${n},"0%")`, s: XS.text },
    ], XS.text);
  });
  const last = first + built.length - 1;
  const t = last + 1;
  push([
    { v: "", s: XS.totalText },
    { v: "TOTAL", s: XS.totalText },
    { v: `${built.length} brand`, s: XS.totalText },
    { f: `SUM(D${first}:D${last})`, s: XS.totalNum },
    { f: `SUM(E${first}:E${last})`, s: XS.totalNum },
    { f: `IF(COUNT(F${first}:F${last})=0,"",SUM(F${first}:F${last}))`, s: XS.totalNum },
    { f: `IF(COUNT(G${first}:G${last})=0,"",SUM(G${first}:G${last}))`, s: XS.totalNum },
    { f: `SUM(H${first}:H${last})`, s: XS.totalNum },
    { f: `TEXT(H${t}/D${t},"0%")`, s: XS.totalText },
  ]);
  sheets.unshift({ name: names[0], cols: [5, 22, 20, 9, 11, 11, 10, 11, 10], rows: rowsS, rowStyle: st, merges: ["A1:I1", "A2:I2", "A3:I3"], freezeRow: first, filterRow: first - 1 });
  return { sheets, brands, title };
}

/** "SO-ACC_UNIQ_20261208.xlsx" */
export const soFileName = (title: string, isoDate: string) => `SO-ACC_${title.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "Brand"}_${isoDate.replace(/-/g, "")}.xlsx`;
