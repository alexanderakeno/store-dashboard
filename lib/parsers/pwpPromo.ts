import type { PromoRange } from "@/types/samsungPromo";
import type { PwpDevice, PwpItem, PwpOffer, PwpProgram } from "@/types/pwpPromo";
import { parseRanges, type Cell, type SheetGrid } from "./samsungPromo";

const text = (c: Cell) => (c == null ? "" : String(c)).replace(/\s+/g, " ").trim();
const up = (c: Cell) => text(c).toUpperCase();
const money = (c: Cell): number | null => {
  if (typeof c === "number" && Number.isFinite(c)) return Math.round(c);
  const s = text(c).replace(/[^\d]/g, "");
  return s ? Number(s) : null;
};

const MONTHS: Record<string, number> = { JANUARI: 1, FEBRUARI: 2, MARET: 3, APRIL: 4, MEI: 5, JUNI: 6, JULI: 7, AGUSTUS: 8, SEPTEMBER: 9, OKTOBER: 10, NOVEMBER: 11, DESEMBER: 12, JANUARY: 1, FEBRUARY: 2, MARCH: 3, MAY: 5, JUNE: 6, JULY: 7, AUGUST: 8, OCTOBER: 10, DECEMBER: 12 };

/** Promo end used for "… - Further Notice" periods. */
export const FURTHER = "2099-12-31";

/** "1 Oktober - 31 Desember 2026", "17 Juli 2026 - Further" → date ranges. */
export function pwpRanges(period: string, year: number): PromoRange[] {
  const s = period.toUpperCase();
  if (/FURTHER|SELANJUTNYA|SELAMANYA/.test(s)) {
    const m = s.match(new RegExp(`(\\d{1,2})\\s*(${Object.keys(MONTHS).join("|")})\\s*(\\d{4})?`));
    if (m) return [{ from: `${m[3] ?? year}-${String(MONTHS[m[2]]).padStart(2, "0")}-${m[1].padStart(2, "0")}`, to: FURTHER }];
  }
  return parseRanges(period, year);
}

/** Brand of a program from its title / device names. */
export function brandOf(texts: string[]): string {
  const s = texts.join(" ").toUpperCase();
  const brands: Array<[RegExp, string]> = [
    [/IPHONE|IPAD|MACBOOK|\bMBA\b|\bMBP\b|\bIMAC\b|APPLE WATCH|AIRPODS|DIGIMAP/, "Apple"],
    [/SAMSUNG|GALAXY/, "Samsung"],
    [/XIAOMI|REDMI|POCO/, "Xiaomi"],
    [/HUAWEI/, "Huawei"],
    [/INFINIX/, "Infinix"],
    [/MOTOROLA|MOTO\b/, "Motorola"],
    [/OPPO/, "Oppo"],
    [/VIVO/, "Vivo"],
    [/REALME/, "Realme"],
    [/HONOR/, "Honor"],
    [/TECNO/, "Tecno"],
  ];
  return brands.find(([re]) => re.test(s))?.[1] ?? "Lainnya";
}

/** MOP codes written in a BR cell: "BR 88020 V11 MOP BTS: XIAOMI100" → ["XIAOMI100"]. */
export const mopCodes = (br: string) => [...br.toUpperCase().matchAll(/MOP[^:]*:\s*([A-Z0-9]+)/g)].map((m) => m[1]);

interface Cols {
  devArt: number;
  devDesc: number;
  devPrice: number;
  accArt: number;
  accDesc: number;
  accPrice: number;
  total: number;
  cashback: number;
  after: number;
  br: number;
}

/** Column roles of the "Digiplus Article | Description | Current Price …" header (Batam columns ignored). */
function colsOf(row: Cell[]): Cols | null {
  const h = row.map(up);
  const desc = h.flatMap((x, i) => (x === "DESCRIPTION" ? [i] : []));
  if (desc.length < 2 || !h[0]?.includes("ARTICLE")) return null;
  const local = (i: number) => !h[i].startsWith("BATAM");
  const after = h.findIndex((x, i) => x.startsWith("HARGA SETELAH") && local(i));
  const total = h.findIndex((x, i) => x.startsWith("TOTAL HARGA") && local(i));
  const between = h.map((_, i) => i).filter((i) => i > total && i < after && local(i));
  const cashback = between.find((i) => h[i].includes("PWP")) ?? between[0] ?? -1;
  const price = (from: number, to: number) => h.findIndex((x, i) => i > from && i < to && x.startsWith("CURRENT PRICE") && local(i));
  const accArt = h.findIndex((x, i) => i > desc[0] && x.includes("ARTICLE"));
  const c: Cols = { devArt: 0, devDesc: desc[0], devPrice: price(desc[0], accArt), accArt, accDesc: desc[1], accPrice: price(desc[1], h.length), total, cashback, after, br: h.findIndex((x) => x === "BR") };
  return c.after < 0 || c.cashback < 0 || c.accArt < 0 || c.devPrice < 0 || c.accPrice < 0 ? null : c;
}

const idOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "pwp";

interface Combo {
  device: PwpDevice;
  items: PwpItem[];
  total: number | null;
  cashback: number;
  after: number | null;
  br: string;
}

/** One sheet of the PWP workbook, or null when it has no PWP table. */
export function parsePwpSheet(g: SheetGrid, year: number): { program: PwpProgram; warnings: string[] } | null {
  const hi = g.rows.findIndex((r) => !!colsOf(r ?? []));
  if (hi < 0) return null;
  const c = colsOf(g.rows[hi])!;
  const label = (k: RegExp) => text(g.rows.slice(0, hi).find((r) => k.test(up(r?.[0])))?.[1]);
  const title = text(g.rows.slice(0, hi).map((r) => r?.[0]).find((x) => /PWP|PROMO/i.test(text(x)))) || g.name;
  const br = label(/^NO\.? ?BR/);
  const period = label(/^PERIODE/);

  const combos: Combo[] = [];
  for (const row of g.rows.slice(hi + 1)) {
    if (!row) continue;
    const devArt = up(row[c.devArt]);
    const accArt = up(row[c.accArt]);
    const accDesc = text(row[c.accDesc]);
    if (!devArt) {
      // a bundle continues on the next rows: another code of the same item, or another item
      const last = combos[combos.length - 1];
      if (!last || !accArt) continue;
      const same = last.items.find((it) => it.description.toUpperCase() === accDesc.toUpperCase());
      if (same) same.articles.includes(accArt) || same.articles.push(accArt);
      else last.items.push({ articles: [accArt], description: accDesc, price: money(row[c.accPrice]) ?? 0 });
      continue;
    }
    if (!accArt || !/[A-Z]/.test(devArt)) continue;
    combos.push({
      device: { article: devArt, description: text(row[c.devDesc]), price: money(row[c.devPrice]) ?? 0 },
      items: [{ articles: [accArt], description: accDesc, price: money(row[c.accPrice]) ?? 0 }],
      total: money(row[c.total]),
      cashback: money(row[c.cashback]) ?? 0,
      after: money(row[c.after]),
      br: c.br >= 0 ? text(row[c.br]) : br,
    });
  }
  if (!combos.length) return null;

  const warnings: string[] = [];
  let badTotal = 0;
  let badAfter = 0;
  const devices: PwpDevice[] = [];
  const devIdx = new Map<string, number>();
  const offers: PwpOffer[] = [];
  const offerIdx = new Map<string, number>();
  for (const k of combos) {
    const sum = k.device.price + k.items.reduce((a, it) => a + it.price, 0);
    if (k.total != null && k.total !== sum) badTotal++;
    if (k.after != null && k.after !== (k.total ?? sum) - k.cashback) badAfter++;
    let d = devIdx.get(k.device.article);
    if (d == null) {
      d = devices.length;
      devIdx.set(k.device.article, d);
      devices.push(k.device);
    }
    const key = `${k.items.map((it) => `${it.description.toUpperCase()}@${it.price}`).join("+")}|${k.cashback}|${k.br}`;
    let o = offerIdx.get(key);
    if (o == null) {
      o = offers.length;
      offerIdx.set(key, o);
      offers.push({ items: k.items.map((it) => ({ ...it, articles: [...it.articles] })), cashback: k.cashback, br: k.br.replace(/\s+/g, " "), codes: mopCodes(k.br), devices: [] });
    } else {
      // the same item may come with other article codes on other rows
      offers[o].items.forEach((it, i) => k.items[i]?.articles.forEach((a) => it.articles.includes(a) || it.articles.push(a)));
    }
    if (!offers[o].devices.includes(d)) offers[o].devices.push(d);
  }
  if (badTotal) warnings.push(`${g.name}: ${badTotal} baris "Total harga sebelum cashback" tidak sama dengan harga HP + aksesoris.`);
  if (badAfter) warnings.push(`${g.name}: ${badAfter} baris "Harga setelah cashback" tidak sama dengan total − cashback.`);
  const byPrice = new Map<number, number>();
  for (const d of devices) byPrice.set(d.price, (byPrice.get(d.price) ?? 0) + 1);
  const [samePrice, same] = [...byPrice].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
  if (devices.length >= 6 && same >= devices.length * 0.7 && new Set(devices.map((d) => d.description.split(" ").slice(0, 3).join(" "))).size >= 4)
    warnings.push(`${g.name}: ${same} dari ${devices.length} HP tertulis dengan harga sama (${samePrice.toLocaleString("id-ID")}) padahal modelnya berbeda — kemungkinan salah ketik, dashboard memakai harga Price List.`);

  const program: PwpProgram = {
    id: idOf(g.name),
    sheet: g.name,
    title: title.replace(/\s+/g, " "),
    brand: brandOf([title, ...devices.slice(0, 3).map((d) => d.description)]),
    br: br.replace(/\s+/g, " "),
    period,
    ranges: pwpRanges(period, year),
    devices,
    offers,
  };
  return { program, warnings };
}

const MON: Record<string, number> = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MEI: 5, MAY: 5, JUN: 6, JUL: 7, AGU: 8, AUG: 8, SEP: 9, OKT: 10, OCT: 10, NOV: 11, DES: 12, DEC: 12 };

/** "6 Dec 2026 - 13 Jan 2027", "5 Dec - 13 January 2027", "15 Jan-further" → one range ("further" = open-ended). */
export function bundlingRanges(period: string, year: number): PromoRange[] {
  const s = period.toUpperCase();
  const toks = [...s.matchAll(/(\d{1,2})\s*([A-Z]{3,})\.?\s*(\d{4})?/g)].flatMap((m) => {
    const mo = MON[m[2].slice(0, 3)];
    return mo ? [{ d: Number(m[1]), m: mo, y: m[3] ? Number(m[3]) : null }] : [];
  });
  if (!toks.length) return [];
  const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const [a, b] = toks;
  const further = /FURTHER|SELANJUTNYA/.test(s) || !b;
  const toY = b ? b.y ?? a.y ?? year : year;
  let fromY = a.y ?? (b ? toY : year);
  if (b && !a.y && (a.m > b.m || (a.m === b.m && a.d > b.d))) fromY = toY - 1;
  return [{ from: iso(fromY, a.m, a.d), to: further ? FURTHER : iso(toY, b.m, b.d) }];
}

const ARTICLE = /^[A-Z0-9][A-Z0-9/.\-]{4,}$/;
/** iPhone generation named in a text ("IPHONE 17 PRO", "IP18 PRO PM", "IPHONE AIR") → "17", "18", "AIR"; "" when none. */
function iphoneGen(desc: string): string {
  const s = desc.toUpperCase().replace(/\bIP ?(\d{2}E?)\b/g, "IPHONE $1");
  const m = s.match(/IPHONE (\d{2}E?|AIR|DUO)(?: (AIR))?\b/);
  return m ? (m[2] ? "AIR" : m[1]) : "";
}
/** How "main" a product is: the higher side of a bundle is the device, the other side the accessory. */
const rank = (desc: string) => {
  const d = desc.toUpperCase();
  if (/IPHONE/.test(d) && !/CASE|WALLET|STRAP|GLASS|LENS|CABLE|ADAPTER|CHARGER|COMBAT|OPTIX|FRAMEGUARD|SCREEN|MAGSAFE/.test(d)) return 5;
  if (/\bIPAD\b|IPAD PRO|IPAD AIR|IPAD WI|\bMBA\b|\bMBP\b|MACBOOK|\bIMAC\b|INCH IPAD/.test(d) && !/CASE|COVER|KEYBOARD|PENCIL|FOLIO/.test(d)) return 4;
  if (/APPLE WATCH/.test(d) && /GPS|CEL|ULTRA/.test(d)) return 3;
  if (/AIRPODS/.test(d)) return 2;
  return 1;
};

/**
 * One sheet of the Digimap bundling workbook ("Article | Desc | Current Price | Bundling with : | … | Benefit Bundling for customer").
 * The two sides are two LISTS (not pairs): any product of the left list with any product of the right list.
 * The side with the main products (iPhone > iPad / Mac > Watch > AirPods > accessories) becomes the devices,
 * the other side the accessories, each with the benefit written on its own row.
 */
export function parseBundlingSheet(g: SheetGrid, year: number): { program: PwpProgram; warnings: string[] } | null {
  const hi = g.rows.findIndex((r) => up(r?.[0]) === "ARTICLE" && (r ?? []).some((c) => up(c).startsWith("BUNDLING WITH")));
  if (hi < 0) return null;
  const h = (g.rows[hi] ?? []).map(up);
  const sub = (g.rows[hi + 1] ?? []).map(up);
  const benefit = h.findIndex((x) => x.startsWith("BENEFIT"));
  if (benefit < 0) return null;
  const brCol = [h, sub].map((r) => r.findIndex((x) => /^NO\.? ?BR/.test(x))).find((i) => i >= 0) ?? -1;
  const head = g.rows.slice(0, hi).map((r) => text(r?.[0]));
  const after = (re: RegExp) => head.find((x) => re.test(x.toUpperCase()))?.replace(/^[^:=]*[:=]\s*/, "").trim() ?? "";
  const period = after(/^EFFECTIVE/);
  const br = after(/^NO\.? ?BR/);

  type Side = { article: string; description: string; price: number; cashback: number | null; br: string };
  const left = new Map<string, Side>();
  const right = new Map<string, Side>();
  for (const row of g.rows.slice(hi + 1)) {
    if (!row) continue;
    const cb = money(row[benefit]);
    const rowBr = brCol >= 0 ? text(row[brCol]) : "";
    const add = (m: Map<string, Side>, a: Cell, d: Cell, p: Cell) => {
      const article = up(a).replace(/\s+/g, "");
      // no price (empty / #N/A) = not sold any more: skipped, else it would show as free
      if (!ARTICLE.test(article) || /^(ARTICLE|CASH)$/.test(article) || !/[A-Z]/.test(article) || !text(d) || /#N\/A/.test(text(d)) || !money(p)) return false;
      if (!m.has(article)) m.set(article, { article, description: text(d), price: money(p) ?? 0, cashback: null, br: "" });
      return true;
    };
    add(left, row[0], row[1], row[2]);
    if (add(right, row[3], row[4], row[5])) {
      const r = right.get(up(row[3]).replace(/\s+/g, ""))!;
      if (cb != null && r.cashback == null) r.cashback = cb;
      if (rowBr && !/#N\/A/.test(rowBr) && !r.br) r.br = rowBr;
    }
    // benefit written on a row of the left list only (right list shorter)
    if (cb != null && !text(row[3])) {
      const l = left.get(up(row[0]).replace(/\s+/g, ""));
      if (l && l.cashback == null) l.cashback = cb;
    }
  }
  if (!left.size || !right.size) return null;
  const med = (m: Map<string, Side>) => {
    const r = [...m.values()].map((x) => rank(x.description)).sort((a, b) => a - b);
    const p = [...m.values()].map((x) => x.price).sort((a, b) => a - b);
    return [r[Math.floor(r.length / 2)], p[Math.floor(p.length / 2)]];
  };
  const [lr, lp] = med(left);
  const [rr, rp] = med(right);
  const leftIsDevice = lr !== rr ? lr > rr : lp >= rp;
  const devSide = leftIsDevice ? left : right;
  const accSide = leftIsDevice ? right : left;
  // benefits sit on the accessory rows; when the file wrote them on the device rows only, every accessory gets the usual one
  const counts = new Map<number, number>();
  for (const x of [...accSide.values(), ...devSide.values()]) if (x.cashback != null) counts.set(x.cashback, (counts.get(x.cashback) ?? 0) + 1);
  const usual = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;

  const devices: PwpDevice[] = [...devSide.values()].map((d) => ({ article: d.article, description: d.description, price: d.price }));
  const gens = devices.map((d) => iphoneGen(d.description));
  const offers: PwpOffer[] = [];
  const offerIdx = new Map<string, number>();
  for (const a of accSide.values()) {
    const cashback = a.cashback ?? usual;
    if (!cashback) continue;
    const gen = iphoneGen(a.description);
    // an iPhone case / lens for one generation goes only with that generation
    const devs = devices.map((_, i) => i).filter((i) => !gen || !gens[i] || gens[i] === gen);
    if (!devs.length) continue;
    const obr = (a.br || br).replace(/\s+/g, " ");
    const key = `${a.description.toUpperCase()}@${a.price}|${cashback}|${obr}|${devs.join(",")}`;
    const o = offerIdx.get(key);
    if (o != null) {
      offers[o].items[0].articles.includes(a.article) || offers[o].items[0].articles.push(a.article);
      continue;
    }
    offerIdx.set(key, offers.length);
    const all = devs.length === devices.length;
    offers.push({ items: [{ articles: [a.article], description: a.description, price: a.price }], cashback, br: obr, codes: mopCodes(obr), devices: all ? [] : devs, ...(all ? { allDevices: true } : {}) });
  }
  if (!offers.length) return null;
  const title = g.name.replace(/\s+/g, " ").trim();
  return {
    program: { id: idOf(`digimap-${g.name}`), sheet: g.name, title, brand: brandOf([title, ...devices.slice(0, 3).map((d) => d.description)]), br: br.replace(/\s+/g, " "), period, ranges: bundlingRanges(period, year), devices, offers },
    warnings: [],
  };
}

/** A stored program is one sheet cell (max 50.000 characters): a very long sheet is split into parts. */
const PART_MAX = 47_000;
function splitBig(p: PwpProgram): PwpProgram[] {
  const size = JSON.stringify(p).length;
  if (size <= PART_MAX || p.offers.length < 2) return [p];
  const n = Math.ceil(size / PART_MAX);
  const per = Math.ceil(p.offers.length / n);
  return Array.from({ length: n }, (_, i) => ({ ...p, id: `${p.id}-${i + 1}`, title: `${p.title} (${i + 1}/${n})`, offers: p.offers.slice(i * per, (i + 1) * per) })).filter((x) => x.offers.length);
}

/** Every PWP sheet of the workbook. */
export function parsePwpPromo(sheets: SheetGrid[], opts: { title: string; year?: number }) {
  const year = opts.year ?? Number(opts.title.match(/\b(20\d{2})\b/)?.[1] ?? new Date().getFullYear());
  const programs: PwpProgram[] = [];
  const warnings: string[] = [];
  const ids = new Set<string>();
  for (const g of sheets) {
    const r = parsePwpSheet(g, year) ?? parseBundlingSheet(g, year);
    if (!r) continue;
    for (const part of splitBig(r.program)) {
      let id = part.id;
      for (let n = 2; ids.has(id); n++) id = `${part.id}-${n}`;
      ids.add(id);
      programs.push({ ...part, id });
    }
    warnings.push(...r.warnings);
    if (!r.program.ranges.length) warnings.push(`${g.name}: periode "${r.program.period}" tidak terbaca — dianggap selalu aktif.`);
  }
  return { title: opts.title, programs, warnings };
}
