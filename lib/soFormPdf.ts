import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { SO_SPV, type SoBrand, type SoFormMeta } from "@/lib/domain/soForm";
import type { AccRow } from "@/lib/domain/accPrice";

/**
 * Manual stock opname form as a printable A4 PDF: a summary page (several brands), then per brand
 * a table with the system qty and empty Qty Fisik / Selisih / Keterangan boxes to fill by hand,
 * the header repeated on every page and the PIC / SPV signatures at the end of each brand.
 */

/** Standard PDF fonts only speak WinAnsi: drop anything else (emoji, CJK …). */
const safe = (s: string) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/[^\x20-\x7e\xa0-\xff]/g, "");
const nf = new Intl.NumberFormat("id-ID");
const num = (n: number) => nf.format(Math.round(n));

const W = 595.28;
const H = 841.89;
const M = 28;
const INK = rgb(0.1, 0.12, 0.16);
const GREY = rgb(0.38, 0.4, 0.45);
const LINE = rgb(0.62, 0.64, 0.68);
const NAVY = rgb(0.12, 0.23, 0.37);
const FILL = rgb(1, 0.97, 0.8);
const ZEBRA = rgb(0.965, 0.97, 0.98);
const TOTAL = rgb(0.91, 0.93, 0.95);
const WHITE = rgb(1, 1, 1);

interface Col { title: string; w: number; align?: "l" | "c" | "r"; fill?: boolean }
const ITEM_COLS: Col[] = [
  { title: "No", w: 20, align: "r" },
  { title: "Article", w: 78 },
  { title: "Description", w: 158 },
  { title: "Kategori", w: 50 },
  { title: "Harga", w: 50, align: "r" },
  { title: "Qty Sistem", w: 42, align: "c" },
  { title: "Qty Fisik", w: 40, align: "c", fill: true },
  { title: "Selisih", w: 36, align: "c", fill: true },
  { title: "Keterangan", w: 65.28, fill: true },
];
const SUM_COLS: Col[] = [
  { title: "No", w: 22, align: "r" },
  { title: "Brand", w: 120 },
  { title: "PIC", w: 105 },
  { title: "Artikel", w: 46, align: "r" },
  { title: "Qty Sistem", w: 52, align: "r" },
  { title: "Qty Fisik", w: 52, align: "c", fill: true },
  { title: "Selisih", w: 52, align: "c", fill: true },
  { title: "Paraf PIC", w: 90.28, align: "c", fill: true },
];

class Doc {
  page!: PDFPage;
  y = 0;
  pages: Array<{ page: PDFPage; label: string }> = [];
  constructor(readonly pdf: PDFDocument, readonly reg: PDFFont, readonly bold: PDFFont, readonly ital: PDFFont) {}

  add(label: string) {
    this.page = this.pdf.addPage([W, H]);
    this.pages.push({ page: this.page, label });
    this.y = H - M;
  }

  /** Text shrunk (down to `min`) then cut with ".." to fit `maxW`. */
  fit(s: string, font: PDFFont, size: number, maxW: number, min = 5.5): [string, number] {
    let str = safe(s);
    let sz = size;
    while (sz > min && font.widthOfTextAtSize(str, sz) > maxW) sz -= 0.25;
    if (font.widthOfTextAtSize(str, sz) > maxW) {
      while (str.length > 1 && font.widthOfTextAtSize(`${str}..`, sz) > maxW) str = str.slice(0, -1);
      str = `${str.trimEnd()}..`;
    }
    return [str, sz];
  }

  text(s: string, x: number, y: number, o: { font?: PDFFont; size?: number; color?: ReturnType<typeof rgb>; maxW?: number; align?: "l" | "c" | "r" } = {}) {
    const font = o.font ?? this.reg;
    const [str, size] = this.fit(s, font, o.size ?? 8, o.maxW ?? W - 2 * M);
    const w = font.widthOfTextAtSize(str, size);
    const tx = o.align === "r" ? x - w : o.align === "c" ? x - w / 2 : x;
    this.page.drawText(str, { x: tx, y, size, font, color: o.color ?? INK });
  }

  /** Two lines max (word wrap), each fitted. */
  wrap2(s: string, font: PDFFont, size: number, maxW: number): string[] {
    const words = safe(s).split(/\s+/).filter(Boolean);
    const first: string[] = [];
    while (words.length && (!first.length || font.widthOfTextAtSize([...first, words[0]].join(" "), size) <= maxW)) first.push(words.shift()!);
    return words.length ? [first.join(" "), words.join(" ")] : [first.join(" ")];
  }

  tableHead(cols: Col[]) {
    const h = 18;
    let x = M;
    this.page.drawRectangle({ x: M, y: this.y - h, width: W - 2 * M, height: h, color: NAVY });
    for (const c of cols) {
      this.text(c.title, x + c.w / 2, this.y - h / 2 - 2.6, { font: this.bold, size: 7.2, color: WHITE, maxW: c.w - 4, align: "c" });
      x += c.w;
    }
    this.y -= h;
  }

  /** One table row; `cells` already formatted. Returns nothing — advances y. */
  row(cols: Col[], cells: Array<string | string[]>, h: number, o: { bold?: boolean; bg?: ReturnType<typeof rgb> } = {}) {
    const top = this.y;
    if (o.bg) this.page.drawRectangle({ x: M, y: top - h, width: W - 2 * M, height: h, color: o.bg });
    let x = M;
    cols.forEach((c, i) => {
      if (c.fill && !o.bold) this.page.drawRectangle({ x, y: top - h, width: c.w, height: h, color: FILL });
      this.page.drawRectangle({ x, y: top - h, width: c.w, height: h, borderColor: LINE, borderWidth: 0.5 });
      const v = cells[i] ?? "";
      const font = o.bold ? this.bold : this.reg;
      if (Array.isArray(v)) {
        const lh = 7.6;
        const y0 = top - h / 2 + ((v.length - 1) * lh) / 2 - 2.4;
        v.forEach((line, k) => this.text(line, x + 3, y0 - k * lh, { font, size: 6.8, maxW: c.w - 6 }));
      } else if (v) {
        const ax = c.align === "r" ? x + c.w - 3 : c.align === "c" ? x + c.w / 2 : x + 3;
        this.text(v, ax, top - h / 2 - 2.5, { font, size: 7.2, maxW: c.w - 6, align: c.align });
      }
      x += c.w;
    });
    this.y -= h;
  }
}

function brandHeader(d: Doc, b: SoBrand, meta: SoFormMeta, cont: boolean) {
  d.text(meta.title ?? "FORM STOCK OPNAME FISIK - AKSESORIS", M, d.y - 13, { font: d.bold, size: 13 });
  d.text(meta.store, W - M, d.y - 13, { font: d.bold, size: 10, color: GREY, align: "r" });
  d.y -= 30;
  d.text(`Brand: ${b.brand}${cont ? " (lanjutan)" : ""}`, M, d.y, { font: d.bold, size: 10, maxW: 260 });
  d.text(`PIC: ${b.pic || "______________________"}`, M + 280, d.y, { font: d.bold, size: 10, maxW: W - 2 * M - 280 });
  d.y -= 13;
  d.text(`Qty Sistem = SOH per ${meta.sohDate} · ${b.articles} artikel · ${num(b.qty)} pcs · dicetak ${meta.printed}`, M, d.y, { font: d.ital, size: 7.5, color: GREY });
  d.y -= 15;
  d.text("Tanggal SO: ____________________      Jam mulai: ____________      Jam selesai: ____________", M, d.y, { size: 8.5 });
  d.y -= 10;
}

function signatures(d: Doc, pic: string) {
  const colW = (W - 2 * M) / 2;
  const box = (x: number, title: string, name: string) => {
    d.text(title, x, d.y, { font: d.bold, size: 9 });
    d.page.drawLine({ start: { x, y: d.y - 52 }, end: { x: x + colW - 40, y: d.y - 52 }, thickness: 0.6, color: LINE });
    d.text(`Nama: ${name}`, x, d.y - 64, { size: 8.5, maxW: colW - 40 });
    d.text("Tanggal: ____________________", x, d.y - 77, { size: 8.5 });
  };
  box(M, "Dihitung oleh (PIC)", pic || "______________________");
  box(M + colW, "Diperiksa (SPV)", SO_SPV);
  d.y -= 85;
}

const FOOT = 30;

function brandPages(d: Doc, b: SoBrand & { items: AccRow[] }, meta: SoFormMeta) {
  d.add(b.brand);
  brandHeader(d, b, meta, false);
  d.tableHead(ITEM_COLS);
  const descW = ITEM_COLS[2].w - 6;
  b.items.forEach((r, i) => {
    const desc = d.wrap2(r.description || r.article, d.reg, 6.8, descW);
    const h = desc.length > 1 ? 20 : 16;
    if (d.y - h < M + FOOT) {
      d.add(b.brand);
      brandHeader(d, b, meta, true);
      d.tableHead(ITEM_COLS);
    }
    d.row(ITEM_COLS, [String(i + 1), r.article, desc, r.category, r.price != null ? num(r.price) : "", num(r.qty ?? 0), "", "", ""], h, { bg: i % 2 ? ZEBRA : undefined });
  });
  // total + notes + signatures stay together
  if (d.y - (16 + 24 + 95) < M + FOOT) {
    d.add(b.brand);
    brandHeader(d, b, meta, true);
  }
  d.row(ITEM_COLS, ["", "TOTAL", `${b.items.length} artikel`, "", "", num(b.qty), "", "", ""], 16, { bold: true, bg: TOTAL });
  d.y -= 12;
  d.text("Selisih = Qty Fisik - Qty Sistem (minus = kurang, plus = lebih). Barang di rak yang tidak ada di daftar: tulis artikel & qty di Keterangan / bawah tabel.", M, d.y, { font: d.ital, size: 7, color: GREY });
  d.y -= 22;
  signatures(d, b.pic);
}

function summaryPage(d: Doc, brands: SoBrand[], title: string, meta: SoFormMeta) {
  const head = (cont: boolean) => {
    d.text(`STOCK OPNAME AKSESORIS - ${title.toUpperCase()}${cont ? " (lanjutan)" : ""}`, M, d.y - 13, { font: d.bold, size: 13, maxW: W - 2 * M - 60 });
    d.text(meta.store, W - M, d.y - 13, { font: d.bold, size: 10, color: GREY, align: "r" });
    d.y -= 28;
    d.text(`Ringkasan · Qty Sistem = SOH per ${meta.sohDate} · ${brands.length} brand · ${num(brands.reduce((a, b) => a + b.articles, 0))} artikel · ${num(brands.reduce((a, b) => a + b.qty, 0))} pcs · dicetak ${meta.printed}`, M, d.y, { font: d.ital, size: 7.5, color: GREY });
    d.y -= 12;
    d.tableHead(SUM_COLS);
  };
  d.add("Ringkasan");
  head(false);
  brands.forEach((b, i) => {
    if (d.y - 16 < M + FOOT) {
      d.add("Ringkasan");
      head(true);
    }
    d.row(SUM_COLS, [String(i + 1), b.brand, b.pic || "-", num(b.articles), num(b.qty), "", "", ""], 16, { bg: i % 2 ? ZEBRA : undefined });
  });
  if (d.y - (16 + 110) < M + FOOT) {
    d.add("Ringkasan");
    head(true);
  }
  d.row(SUM_COLS, ["", "TOTAL", "", num(brands.reduce((a, b) => a + b.articles, 0)), num(brands.reduce((a, b) => a + b.qty, 0)), "", "", ""], 16, { bold: true, bg: TOTAL });
  d.y -= 26;
  const x = M + (W - 2 * M) / 2;
  d.text("Diperiksa (SPV)", x, d.y, { font: d.bold, size: 9 });
  d.page.drawLine({ start: { x, y: d.y - 52 }, end: { x: W - M - 40, y: d.y - 52 }, thickness: 0.6, color: LINE });
  d.text(`Nama: ${SO_SPV}`, x, d.y - 64, { size: 8.5 });
  d.text("Tanggal: ____________________", x, d.y - 77, { size: 8.5 });
}

export async function buildSoPdf(brands: Array<SoBrand & { items: AccRow[] }>, title: string, meta: SoFormMeta): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Form Stock Opname Aksesoris - ${safe(title)}`);
  pdf.setCreator("Store Dashboard");
  const d = new Doc(pdf, await pdf.embedFont(StandardFonts.Helvetica), await pdf.embedFont(StandardFonts.HelveticaBold), await pdf.embedFont(StandardFonts.HelveticaOblique));
  if (brands.length > 1) summaryPage(d, brands, title, meta);
  for (const b of brands) brandPages(d, b, meta);
  const n = d.pages.length;
  d.pages.forEach(({ page, label }, i) => {
    d.page = page;
    d.text(`${meta.store} · SO Aksesoris · ${label}`, M, 16, { size: 7, color: GREY, maxW: 380 });
    d.text(`Hal ${i + 1} / ${n}`, W - M, 16, { size: 7, color: GREY, align: "r" });
  });
  return pdf.save();
}
