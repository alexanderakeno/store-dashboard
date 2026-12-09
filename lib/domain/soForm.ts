/**
 * Manual stock opname form (accessories): one printable sheet per brand with the system qty,
 * an empty "Qty Fisik" column to count into and the difference as a formula. Pure.
 */
import type { AccRow } from "./accPrice";
import { isNonStock } from "./nonStock";

/** Apple accessories are not part of the accessories stock opname. */
const NOT_COUNTED = /^apple$/i;

export const brandKey = (b: string) => b.trim().toUpperCase().replace(/\s+/g, " ");

export interface SoBrand {
  brand: string;
  pic: string;
  articles: number;
  qty: number;
}

/** In-stock articles that are counted: no Apple, no Qoala / Koala protection, no provider products. */
export const soRows = (rows: AccRow[]) => rows.filter((r) => (r.qty ?? 0) > 0 && !NOT_COUNTED.test(r.brand.trim()) && !isNonStock(r));

/** Apple accessories in stock (incl. AirPods) — counted daily on a form of their own. */
export const soAppleRows = (rows: AccRow[]) => rows.filter((r) => (r.qty ?? 0) > 0 && NOT_COUNTED.test(r.brand.trim()) && !isNonStock(r));

/** The daily Apple form: one "brand" APPLE without a PIC (whoever is on duty counts and signs). */
export function soApple(rows: AccRow[]): Array<SoBrand & { items: AccRow[] }> {
  const items = soAppleRows(rows).sort((p, q) => p.category.localeCompare(q.category) || p.description.localeCompare(q.description) || p.article.localeCompare(q.article));
  return items.length ? [{ brand: "APPLE", pic: "", articles: items.length, qty: items.reduce((a, r) => a + (r.qty ?? 0), 0), items }] : [];
}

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
  /** Form title (default "FORM STOCK OPNAME FISIK - AKSESORIS"). */
  title?: string;
}

export interface SoFormPick {
  brand?: string;
  pic?: string;
}

/** Supervisor who checks / signs every stock opname form. */
export const SO_SPV = "Alexander Akeno H";

/** The brands (with their in-stock articles) of one brand, one PIC or all brands. */
export function soPick(rows: AccRow[], pic: Record<string, string> | null | undefined, pick: SoFormPick, picOrder: string[] = []): { brands: Array<SoBrand & { items: AccRow[] }>; title: string } {
  const rank = (p: string) => (picOrder.includes(p) ? picOrder.indexOf(p) : picOrder.length);
  // grouped per PIC (configured order) when PICs are set, else by pcs
  const all = soBrands(rows, pic).sort((a, b) => (picOrder.length ? rank(a.pic) - rank(b.pic) : 0) || b.qty - a.qty || a.brand.localeCompare(b.brand));
  const chosen = pick.brand
    ? all.filter((b) => brandKey(b.brand) === brandKey(pick.brand!))
    : pick.pic
      ? all.filter((b) => brandKey(b.pic) === brandKey(pick.pic!))
      : all;
  const title = pick.brand ? chosen[0]?.brand ?? pick.brand : pick.pic ? `PIC ${pick.pic}` : "Semua Brand";
  const by = new Map<string, AccRow[]>();
  for (const r of soRows(rows)) (by.get(brandKey(r.brand)) ?? by.set(brandKey(r.brand), []).get(brandKey(r.brand))!).push(r);
  const brands = chosen.map((b) => ({
    ...b,
    items: (by.get(brandKey(b.brand)) ?? []).sort((p, q) => p.category.localeCompare(q.category) || p.description.localeCompare(q.description) || p.article.localeCompare(q.article)),
  }));
  return { brands, title };
}

/** "SO-ACC_UNIQ_20261208.pdf" */
export const soFileName = (title: string, isoDate: string, prefix = "SO-ACC") => `${prefix}_${title.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "Brand"}_${isoDate.replace(/-/g, "")}.pdf`;
