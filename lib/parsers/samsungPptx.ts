import type { PromoRange } from "@/types/samsungPromo";
import { parseRanges } from "./samsungPromo";

/**
 * "List Promo Samsung" as a PowerPoint deck: every table is a picture (screenshot of the Excel), so
 * the deck is cut into sections here (one per "PROMO / SAMSUNG GALAXY …" title slide), the AI reads
 * the pictures of each section (/api/samsung-promo/extract), and `assembleSamsungPptx` turns the
 * answers into the same shape the Excel import saves (programs, detail sheets, articles, PWP pairs).
 * No DOM here: runs in the browser and in tests.
 */

/** What is needed from the .pptx (a zip): text of a part, bytes of a part. */
export interface ZipLike {
  text(path: string): string | null;
  bytes(path: string): Uint8Array | null;
}

export interface PptxImage {
  path: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PptxSlide {
  no: number;
  text: string;
  images: PptxImage[];
}

export interface PptxSection {
  title: string;
  slides: number[];
  images: string[];
}

const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1] ?? "";
const decode = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

function rels(zip: ZipLike, path: string): Map<string, string> {
  const dir = path.slice(0, path.lastIndexOf("/"));
  const relPath = `${dir}/_rels/${path.slice(path.lastIndexOf("/") + 1)}.rels`;
  const out = new Map<string, string>();
  for (const m of (zip.text(relPath) ?? "").matchAll(/<Relationship\b[^>]*>/g)) {
    const target = attr(m[0], "Target");
    if (!target || attr(m[0], "TargetMode") === "External") continue;
    out.set(attr(m[0], "Id"), resolve(dir, target));
  }
  return out;
}

function resolve(dir: string, target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const parts = dir.split("/").filter(Boolean);
  for (const p of target.split("/")) {
    if (p === "..") parts.pop();
    else if (p !== ".") parts.push(p);
  }
  return parts.join("/");
}

/** Slides in presentation order with their text and pictures (pictures top-to-bottom, left-to-right). */
export function pptxSlides(zip: ZipLike): PptxSlide[] {
  const pres = zip.text("ppt/presentation.xml");
  if (!pres) throw new Error("Bukan file PowerPoint (.pptx)");
  const presRels = rels(zip, "ppt/presentation.xml");
  const ids = [...pres.matchAll(/<p:sldId\b[^>]*>/g)].map((m) => attr(m[0], "r:id"));
  const slides: PptxSlide[] = [];
  ids.forEach((rid, i) => {
    const path = presRels.get(rid);
    const xml = path ? zip.text(path) : null;
    if (!path || !xml) return;
    const r = rels(zip, path);
    const text = [...xml.matchAll(/<p:sp\b[\s\S]*?<\/p:sp>/g)]
      .map((sp) => [...sp[0].matchAll(/<a:p\b[\s\S]*?<\/a:p>/g)].map((p) => [...p[0].matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((t) => decode(t[1])).join("")).filter((x) => x.trim()).join(" / "))
      .filter(Boolean)
      .join("\n");
    const images: PptxImage[] = [];
    for (const pic of xml.matchAll(/<p:pic\b[\s\S]*?<\/p:pic>/g)) {
      const embed = pic[0].match(/<a:blip\b[^>]*r:embed="([^"]+)"/)?.[1];
      const target = embed ? r.get(embed) : undefined;
      if (!target || !/\.(png|jpe?g|gif|bmp|webp)$/i.test(target)) continue;
      const off = pic[0].match(/<a:off\b[^>]*>/)?.[0] ?? "";
      const ext = pic[0].match(/<a:ext\b[^>]*cx="[^"]*"[^>]*>/)?.[0] ?? "";
      images.push({ path: target, x: Number(attr(off, "x")) || 0, y: Number(attr(off, "y")) || 0, w: Number(attr(ext, "cx")) || 0, h: Number(attr(ext, "cy")) || 0 });
    }
    // reading order: rows (about 1 cm apart = 360000 EMU) top to bottom, then left to right
    images.sort((a, b) => Math.round(a.y / 360000) - Math.round(b.y / 360000) || a.x - b.x);
    slides.push({ no: i + 1, text, images });
  });
  return slides;
}

/** Cover text (period of the whole deck) and one section per "PROMO …" title slide with pictures. */
export function pptxSections(slides: PptxSlide[]): { cover: string; sections: PptxSection[] } {
  const cover = slides.filter((s) => !s.images.length && s.text).map((s) => s.text).find((t) => /PERIOD|PERIODE|\d{4}/i.test(t)) ?? "";
  const sections: PptxSection[] = [];
  let cur: PptxSection | null = null;
  for (const s of slides) {
    if (!s.images.length) continue;
    const title = s.text.replace(/\s*\/\s*/g, " ").replace(/\s+/g, " ").trim();
    if (/^PROMO\b/i.test(title) || !cur) {
      cur = { title: title || `Slide ${s.no}`, slides: [], images: [] };
      sections.push(cur);
    }
    cur.slides.push(s.no);
    for (const im of s.images) if (!cur.images.includes(im.path)) cur.images.push(im.path);
  }
  return { cover, sections };
}

/** Pictures of a section in requests of at most `max` pictures (the AI reads one request at a time). */
export function chunks<T>(list: T[], max: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += max) out.push(list.slice(i, i + max));
  return out;
}

// ---- AI answer → stored promo ----------------------------------------------------------------

/** One row of a summary table ("No | Nama Product | Tipe Promo | Promo Benefit | Promo Code | Periode | Details"). */
export interface AiRow {
  no: number;
  product: string;
  type: string;
  value: number;
  code: string;
  period: string;
  ranges: PromoRange[];
  details: string;
}

/** One detail table: its header ("TRADE IN - GALAXY S26 FE"), period, rules and articles. */
export interface AiSheet {
  name: string;
  period: string;
  ranges: PromoRange[];
  notes: string[];
  /** [article code, product variant, benefit, promo code] */
  articles: Array<[string, string, number, string]>;
}

/** A "list item yang dapat dipilih sebagai pasangan PWP" table and the PWP sheet it belongs to. */
export interface AiPairs {
  sheet: string;
  /** [article code, description] */
  items: Array<[string, string]>;
}

export interface AiSection {
  title: string;
  rows: AiRow[];
  sheets: AiSheet[];
  pairs: AiPairs[];
}

const str = (v: unknown, max = 300) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const num = (v: unknown) => {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(/[^\d]/g, ""));
  return Number.isFinite(n) && n > 0 && n < 1e10 ? Math.round(n) : 0;
};
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const cleanCode = (v: unknown) => str(v, 40).toUpperCase().replace(/\s+/g, "");
/** "BR via ETP", "-", "" are not promo codes typed at the cashier. */
const realCode = (c: string) => !!c && c !== "-" && !/ETP|^BR(VIA)?$/.test(c);
const dash = (s: string) => s.replace(/[–—]/g, "-");
const ARTICLE_RE = /^[A-Z]{3}[A-Z0-9]{1,3}-?[A-Z0-9]{4,}$/;
const isArticle = (a: string) => ARTICLE_RE.test(a) && /\d/.test(a);
const cleanArticle = (v: unknown) => str(v, 40).toUpperCase().replace(/\s+/g, "").replace(/[–—]/g, "-");

function cleanRanges(v: unknown, period: string, year: number): PromoRange[] {
  const r = arr(v)
    .map((x) => ({ from: str((x as Record<string, unknown>)?.from, 10), to: str((x as Record<string, unknown>)?.to, 10) }))
    .filter((x) => ISO.test(x.from) && ISO.test(x.to) && x.from <= x.to);
  return r.length ? r : period ? parseRanges(dash(period), year) : [];
}

/** Trim / type-check one AI answer (never trust its shape). */
export function cleanAiSection(raw: unknown, title: string, year: number): AiSection {
  const b = (raw ?? {}) as Record<string, unknown>;
  const rows: AiRow[] = arr(b.rows).map((x) => {
    const o = (x ?? {}) as Record<string, unknown>;
    const period = str(o.period, 120);
    return { no: num(o.no), product: str(o.product, 200), type: str(o.type, 80), value: num(o.value), code: cleanCode(o.code), period, ranges: cleanRanges(o.ranges, period, year), details: str(o.details, 600) };
  }).filter((r) => r.product && r.type);
  const sheets: AiSheet[] = arr(b.sheets).map((x) => {
    const o = (x ?? {}) as Record<string, unknown>;
    const period = str(o.period, 120);
    return {
      name: str(o.name, 90),
      period,
      ranges: cleanRanges(o.ranges, period, year),
      notes: arr(o.notes).map((n) => str(n, 1200)).filter(Boolean).slice(0, 60),
      articles: arr(o.articles).map((a) => {
        const t = arr(a);
        return [cleanArticle(t[0]), str(t[1], 200), num(t[2]), cleanCode(t[3])] as [string, string, number, string];
      }).filter((a) => isArticle(a[0])),
    };
  }).filter((s) => s.name);
  const pairs: AiPairs[] = arr(b.pairs).map((x) => {
    const o = (x ?? {}) as Record<string, unknown>;
    return { sheet: str(o.sheet, 90), items: arr(o.items).map((a) => [cleanArticle(arr(a)[0]), str(arr(a)[1], 200)] as [string, string]).filter((a) => isArticle(a[0])) };
  }).filter((p) => p.items.length);
  return { title, rows, sheets, pairs };
}

/** Same shape as POST /api/samsung-promo expects (and the Excel parser returns). */
export interface SamsungPptxPayload {
  title: string;
  source: string;
  programs: Array<{ no: number; type: string; name: string; mechanism: string; period: string; ranges: PromoRange[]; combine: string; stores: string[]; codes: string[]; value: number }>;
  articles: Array<{ sheet: string; article: string; description: string; value: number; code: string; normal: null; ranges: PromoRange[]; stores: string[] }>;
  pairs: Array<{ sheet: string; article: string; description: string }>;
  sheets: Array<{ name: string; program: number | null; ranges: PromoRange[]; notes: string[] }>;
  warnings: string[];
}

const rangeKey = (r: PromoRange[]) => r.map((x) => `${x.from}:${x.to}`).join(",");
const rp = (n: number) => `Rp${n.toLocaleString("id-ID")}`;
const isEtp = (r: AiRow) => /ETP/i.test(r.code) || (!realCode(r.code) && /CASHBACK/i.test(r.type));

/**
 * Sections read by the AI → stored promo.
 * - Summary rows: cashback-in-ETP rows stay one program per product (each has its own value);
 *   other rows are grouped per type + code + value + period, the products listed in the name.
 * - Detail tables: sheets merged by name; an article takes the period of the summary row with
 *   the same promo code (the booster columns run shorter than the sheet header says).
 * - PWP pair lists go to the PWP sheet they name, else to the first PWP sheet of the section.
 */
export function assembleSamsungPptx(sections: AiSection[], opts: { title: string; source: string; cover: string; year: number }): SamsungPptxPayload {
  const coverRanges = parseRanges(dash(opts.cover), opts.year);
  const programs: SamsungPptxPayload["programs"] = [];
  const sheets = new Map<string, { name: string; ranges: PromoRange[]; notes: string[]; section: number }>();
  const articles: SamsungPptxPayload["articles"] = [];
  const pairs: SamsungPptxPayload["pairs"] = [];
  const warnings: string[] = [];
  const byCode = new Map<string, number>();

  sections.forEach((sec, si) => {
    const groups = new Map<string, { rows: AiRow[] }>();
    sec.rows.forEach((r, ri) => {
      const key = isEtp(r) ? `etp|${si}|${ri}` : `${r.type.toUpperCase()}|${r.code}|${r.value}|${rangeKey(r.ranges)}`;
      const g = groups.get(key) ?? { rows: [] };
      g.rows.push(r);
      groups.set(key, g);
    });
    for (const { rows } of groups.values()) {
      const r0 = rows[0];
      const no = programs.length + 1;
      const etp = isEtp(r0);
      const products = [...new Set(rows.map((r) => r.product))];
      const code = realCode(r0.code) ? r0.code : "";
      const mechanism = etp
        ? `${r0.value ? `Cashback ${rp(r0.value)}` : "Cashback (nilai sesuai ETP)"} · BR via ETP${r0.details ? ` · ${r0.details}` : ""}`
        : `${r0.type}${r0.value ? ` ${rp(r0.value)}` : ""}${code ? ` · kode ${code}` : ""}`;
      const ranges = r0.ranges.length ? r0.ranges : coverRanges;
      programs.push({
        no,
        type: etp && !/CASHBACK/i.test(r0.type) ? `${r0.type} Cashback` : r0.type,
        name: products.join(" / "),
        mechanism,
        period: r0.period || opts.cover.replace(/^.*?PERIODE?\s*:?\s*/i, ""),
        ranges,
        combine: [...new Set(rows.map((r) => r.details).filter(Boolean))].join(" · "),
        stores: [],
        codes: code ? [code] : [],
        value: r0.value,
      });
      if (code && !byCode.has(code)) byCode.set(code, no);
    }

    const pwpSheets: string[] = [];
    for (const s of sec.sheets) {
      const name = s.name.toUpperCase();
      const prev = sheets.get(name);
      const sheetRanges = s.ranges.length ? s.ranges : prev?.ranges.length ? prev.ranges : coverRanges;
      if (prev) {
        prev.notes.push(...s.notes.filter((n) => !prev.notes.includes(n)));
        if (!prev.ranges.length) prev.ranges = sheetRanges;
      } else sheets.set(name, { name, ranges: sheetRanges, notes: [...s.notes], section: si });
      if (/\bPWP\b/.test(name) && !/BOOSTER|ADDITIONAL|TAMBAHAN/.test(name) && !pwpSheets.includes(name)) pwpSheets.push(name);
      for (const [article, description, value, code] of s.articles) {
        const prog = code ? programs.find((p) => p.codes.includes(code)) : undefined;
        if (code && realCode(code) && !prog) warnings.push(`${sec.title}: kode ${code} (${name}) tidak ada di tabel ringkasan`);
        const ranges = prog?.ranges.length ? prog.ranges : sheetRanges;
        if (articles.some((a) => a.sheet === name && a.article === article && a.code === code)) continue;
        articles.push({ sheet: name, article, description, value, code: realCode(code) ? code : "", normal: null, ranges, stores: [] });
      }
    }
    for (const p of sec.pairs) {
      const named = p.sheet.toUpperCase();
      const sheet = sheets.has(named) && /\bPWP\b/.test(named) ? named : (pwpSheets[0] ?? [...sheets.values()].find((s) => s.section === si && /\bPWP\b/.test(s.name))?.name);
      if (!sheet) {
        warnings.push(`${sec.title}: daftar pasangan PWP tanpa sheet PWP`);
        continue;
      }
      for (const [article, description] of p.items) if (!pairs.some((x) => x.sheet === sheet && x.article === article)) pairs.push({ sheet, article, description });
    }
  });

  // a detail sheet belongs to the summary program of its promo code
  const outSheets = [...sheets.values()].map((s) => {
    const codes = [...new Set(articles.filter((a) => a.sheet === s.name && a.code).map((a) => a.code))];
    const program = codes.map((c) => byCode.get(c)).find((x) => x != null) ?? null;
    return { name: s.name, program, ranges: s.ranges, notes: s.notes };
  });
  return { title: opts.title, source: opts.source, programs, articles, pairs, sheets: outSheets, warnings: [...new Set(warnings)].slice(0, 100) };
}
