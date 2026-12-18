import type { SheetGrid, Cell } from "@/lib/parsers/samsungPromo";
import type { PromoRange, SamsungPromo } from "@/types/samsungPromo";

const BULAN = ["", "JANUARI", "FEBRUARI", "MARET", "APRIL", "MEI", "JUNI", "JULI", "AGUSTUS", "SEPTEMBER", "OKTOBER", "NOVEMBER", "DESEMBER"];

/** Ranges as text the Excel reader parses back: "1 DESEMBER - 13 JANUARI 2027 & 20 - 22 DESEMBER 2026". */
export function rangesText(rs: PromoRange[]): string {
  return rs
    .map(({ from, to }) => {
      const [, m1, d1] = from.split("-").map(Number);
      const [y2, m2, d2] = to.split("-").map(Number);
      return `${d1}${m1 === m2 ? "" : ` ${BULAN[m1]}`} - ${d2} ${BULAN[m2]} ${y2}`;
    })
    .join(" & ");
}

/** Excel sheet name: ≤ 31 chars, no []:*?/\, unique; keeps PWP / TRADE IN / EIP words. */
function sheetNames(names: string[]): Map<string, string> {
  const used = new Set<string>(["LIST PROMO"]);
  const out = new Map<string, string>();
  for (const n of names) {
    let s = n.replace(/[[\]:*?/\\]/g, " ").replace(/\bPROMO\b|\bSAMSUNG\b/gi, "").replace(/\s+/g, " ").trim() || "Sheet";
    if (s.length > 31) s = s.replace(/\bGALAXY\b/gi, "").replace(/\bSERIES\b/gi, "").replace(/\s+/g, " ").trim();
    s = s.slice(0, 31).trim();
    let u = s;
    for (let i = 2; used.has(u.toUpperCase()); i++) u = `${s.slice(0, 28)} ${i}`;
    used.add(u.toUpperCase());
    out.set(n, u);
  }
  return out;
}

/**
 * The promo as workbook sheets in the "List Promo Samsung" Excel format that the importer reads:
 * sheet "List Promo" (one row per program) plus one detail sheet per promo (articles with value /
 * code / period, notes, PWP pair list). Edit the file, then upload it as .xlsx.
 */
export function samsungPromoGrids(p: Pick<SamsungPromo, "title" | "programs" | "articles" | "pairs" | "sheets">): SheetGrid[] {
  const list: Cell[][] = [[p.title], [], ["NO", "JENIS PROMO", "NAMA PROMO", "MEKANISME", "PERIODE", "KETENTUAN PENGGABUNGAN", "NILAI"]];
  for (const g of p.programs) {
    const missing = g.codes.filter((c) => !new RegExp(`KODE PROMO\\s*:?\\s*${c}\\b`, "i").test(g.mechanism));
    const mech = [g.mechanism, ...missing.map((c) => `KODE PROMO : ${c}`)].filter(Boolean).join(" · ");
    const period = g.ranges.length ? rangesText(g.ranges) : g.period;
    list.push([g.no, g.type, g.name, mech, period, g.combine, g.value || null]);
  }
  const names = [...new Set([...p.sheets.map((s) => s.name), ...p.articles.map((a) => a.sheet), ...p.pairs.map((x) => x.sheet)])];
  const short = sheetNames(names);
  const out: SheetGrid[] = [{ name: "List Promo", rows: list }];
  for (const name of names) {
    const sh = p.sheets.find((s) => s.name === name);
    const arts = p.articles.filter((a) => a.sheet === name);
    const pairs = p.pairs.filter((x) => x.sheet === name);
    const rows: Cell[][] = [];
    const notes = (sh?.notes ?? []).filter(Boolean);
    const hasPeriod = notes.some((n) => /PERIODE/i.test(n));
    if (sh?.ranges.length && !hasPeriod) rows.push([`PROMO PERIODE : ${rangesText(sh.ranges)}`]);
    if (arts.length) {
      const normal = arts.some((a) => a.normal);
      rows.push(["ARTICLE CODE", "PRODUCT DESCRIPTION", "NILAI PROMO", "KODE PROMO", "PERIODE", ...(normal ? ["HARGA NORMAL"] : [])]);
      for (const a of arts) rows.push([a.article, a.description, a.value || null, a.code || null, rangesText(a.ranges) || null, ...(normal ? [a.normal] : [])]);
      rows.push([], []);
    }
    for (const n of notes) rows.push([n]);
    if (pairs.length) {
      rows.push([], [], ["List item yang dapat dipilih sebagai pasangan PWP:"], ["KODE ARTIKEL", "PRODUCT DESCRIPTION"]);
      for (const x of pairs) rows.push([x.article, x.description]);
    }
    out.push({ name: short.get(name) ?? name, rows });
  }
  return out;
}
