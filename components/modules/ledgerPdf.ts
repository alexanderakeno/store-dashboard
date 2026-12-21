"use client";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

/** [date ISO, article, name, opening, masuk, sales, keluar, closing] */
export type PdfLedgerRow = [string, string, string, number, number, number, number, number];

const safe = (s: string) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/[^\x20-\x7e\xa0-\xff]/g, "");
const dmy = (d: string) => `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}`;
const W = 841.89;
const H = 595.28;
const M = 30;
const NAVY = rgb(0.05, 0.1, 0.45);
const INK = rgb(0.08, 0.08, 0.1);
const LINE = rgb(0.2, 0.2, 0.25);

/** Number columns: x of the right edge. */
const COLS = [
  { t: ["Opening", "Stock"], x: 470 },
  { t: ["Stok", "Masuk"], x: 545 },
  { t: ["Sales"], x: 615 },
  { t: ["Keluar", "Non-Sales"], x: 700 },
  { t: ["Closing", "Bal."], x: W - M },
];

/**
 * Stock Ledger as a printable PDF in the layout of the store system's "Stock Ledger Report":
 * per date, each article with its opening stock, movements and closing balance, then the day total.
 */
export async function ledgerPdf(o: { rows: PdfLedgerRow[]; from: string; to: string; store: string; company: string }): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const reg = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const now = new Date();
  const stamp = `${String(now.getDate()).padStart(2, "0")}-${String(now.getMonth() + 1).padStart(2, "0")}-${now.getFullYear()}`;
  const time = now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" }).replace(/\s/g, "");
  const pages: PDFPage[] = [];
  let page!: PDFPage;
  let y = 0;
  const text = (s: string, x: number, yy: number, f: PDFFont, size: number, color = INK, align: "l" | "r" | "c" = "l") => {
    const t = safe(s);
    const w = f.widthOfTextAtSize(t, size);
    page.drawText(t, { x: align === "r" ? x - w : align === "c" ? x - w / 2 : x, y: yy, size, font: f, color });
  };
  const fit = (s: string, f: PDFFont, size: number, max: number) => {
    let t = safe(s);
    while (t.length > 3 && f.widthOfTextAtSize(t, size) > max) t = t.slice(0, -2);
    return t;
  };
  const newPage = () => {
    page = doc.addPage([W, H]);
    pages.push(page);
    text(o.company, W / 2, H - 40, bold, 13, NAVY, "c");
    text("Store :", M, H - 62, bold, 8, NAVY);
    text(o.store, M + 30, H - 62, reg, 8);
    text("Date :", 600, H - 62, bold, 8, NAVY);
    text(stamp, 628, H - 62, reg, 8);
    text("Time :", 700, H - 62, bold, 8, NAVY);
    text(time, 728, H - 62, reg, 8);
    text(`Stock Ledger Report For The Period ${dmy(o.from)} To ${dmy(o.to)}`, W / 2, H - 82, bold, 9.5, NAVY, "c");
    page.drawLine({ start: { x: M, y: H - 90 }, end: { x: W - M, y: H - 90 }, thickness: 1, color: LINE });
    text("Date", M, H - 102, bold, 7.5);
    text("Item No. /", M + 50, H - 102, bold, 7.5);
    text("Name", M + 50, H - 111, bold, 7.5);
    for (const c of COLS) c.t.forEach((t, i) => text(t, c.x, H - 102 - i * 9, bold, 7.5, INK, "r"));
    page.drawLine({ start: { x: M, y: H - 120 }, end: { x: W - M, y: H - 120 }, thickness: 1, color: LINE });
    y = H - 136;
  };
  const need = (h: number) => {
    if (y - h < 40) newPage();
  };
  newPage();
  const byDate = new Map<string, PdfLedgerRow[]>();
  for (const r of [...o.rows].sort((a, b) => a[0].localeCompare(b[0]) || a[2].localeCompare(b[2]))) (byDate.get(r[0]) ?? byDate.set(r[0], []).get(r[0])!).push(r);
  if (!byDate.size) text("Tidak ada pergerakan stok pada periode ini.", M, y, reg, 9);
  for (const [d, rows] of byDate) {
    need(60);
    text(dmy(d), M, y, reg, 8.5);
    y -= 18;
    const tot = [0, 0, 0];
    for (const r of rows) {
      need(36);
      text(fit(`${r[1]} / ${r[2]}`, reg, 8, 400), M + 20, y, reg, 8);
      y -= 15;
      text(String(r[3]), COLS[0].x, y, bold, 8, INK, "r");
      [r[4], r[5], r[6]].forEach((v, i) => {
        tot[i] += v;
        text(String(v), COLS[i + 1].x, y, reg, 8, INK, "r");
      });
      text(String(r[7]), COLS[4].x, y, bold, 8, INK, "r");
      y -= 15;
    }
    need(22);
    text(`Total For  ${dmy(d)} :`, M + 20, y, bold, 7.5, NAVY);
    tot.forEach((v, i) => text(String(v), COLS[i + 1].x, y, reg, 8, INK, "r"));
    page.drawLine({ start: { x: M + 20, y: y - 3 }, end: { x: COLS[3].x + 5, y: y - 3 }, thickness: 0.6, color: LINE });
    y -= 20;
  }
  pages.forEach((p, i) => {
    const t = `Page :  ${i + 1} of ${pages.length}`;
    p.drawText(t, { x: W / 2 - reg.widthOfTextAtSize(t, 8) / 2, y: 20, size: 8, font: reg, color: INK });
  });
  return doc.save();
}
