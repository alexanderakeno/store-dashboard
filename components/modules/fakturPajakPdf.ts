"use client";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import type { FpForm } from "@/lib/domain/fakturPajak";
import type { PcImage } from "./pettyCashPdf";

/** Standard PDF fonts only speak WinAnsi: drop anything else. */
const safe = (s: string) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/[^\x20-\x7e\xa0-\xff]/g, "");

const W = 595.28;
const H = 841.89;
const BLACK = rgb(0, 0, 0);
const BLUE = rgb(0.05, 0.1, 0.95);
const GRAY = rgb(0.78, 0.78, 0.78);
/** The QF10 sheet was laid out in pixels on a 913 px wide page: same positions, in points. */
const K = W / 913;
const px = (v: number) => v * K;
const top = (v: number) => H - px(v);

/**
 * Page 1: "Create New Customer Master Request Invoice Tax Form", same layout as the store's sheet.
 * Signature lines stay empty (signed by hand).
 */
function drawForm(page: PDFPage, reg: PDFFont, bold: PDFFont, f: FpForm, sign: { name: string; img: PDFImage | null } | null) {
  const FS = 7.6;
  const text = (s: string, x: number, y: number, o: { font?: PDFFont; size?: number; color?: ReturnType<typeof rgb>; maxW?: number } = {}) => {
    const font = o.font ?? bold;
    let size = o.size ?? FS;
    const str = safe(s);
    if (o.maxW) while (size > 5.6 && font.widthOfTextAtSize(str, size) > o.maxW) size -= 0.2;
    page.drawText(str, { x: px(x), y: top(y), size, font, color: o.color ?? BLACK });
    return size;
  };
  // frame: top line, bottom line, left / right borders, inner right column
  const L = px(14), R = px(899), IN = px(830), T = top(125), B = top(1017);
  page.drawLine({ start: { x: L, y: T }, end: { x: R, y: T }, thickness: 1, color: BLACK });
  page.drawLine({ start: { x: L, y: B }, end: { x: R, y: B }, thickness: 1, color: BLACK });
  page.drawLine({ start: { x: L, y: T }, end: { x: L, y: B }, thickness: 1, color: BLACK });
  page.drawLine({ start: { x: R, y: T }, end: { x: R, y: B }, thickness: 1, color: BLACK });
  page.drawLine({ start: { x: IN, y: T }, end: { x: IN, y: B }, thickness: 1, color: BLACK });
  // grey title box over the top line
  page.drawRectangle({ x: px(60), y: top(128), width: px(552), height: px(32), color: GRAY, borderColor: BLACK, borderWidth: 1.4 });
  text("Create New Customer Master Request Invoice Tax Form", 66, 117, { size: 9.4 });
  text(`Date : ${f.date}`, 617, 118, { size: 8.4 });

  const LBL = 60, COLON = 272, VAL = 282, MID = 465;
  const valW = px(IN / K - VAL - 6);
  const row = (label: string, value: string, y: number) => {
    text(label, LBL, y);
    text(":", COLON, y);
    if (value) text(value, VAL, y, { maxW: valW });
  };
  text("Customer Code :", MID, 156);
  row("Company Code", f.companyCode, 176);
  row("Customer Group", "Export / Raw Mat / F. Good/ Non Trade", 196);
  row("Customer Name", f.customerName, 255);
  // NPWP No. + NPWP name on one line
  text("NPWP  No.", LBL, 274);
  text(":", COLON, 274);
  text(f.npwpNo, VAL, 274, { maxW: px(MID - VAL - 8) });
  text(`NPWP name : ${f.npwpName || f.customerName}`, MID, 274, { maxW: px(IN / K - MID - 6) });
  // address: one line when it fits (smaller type if needed), otherwise two lines
  text("Address", LBL, 294);
  text(":", COLON, 294);
  const addr = safe(f.address);
  if (bold.widthOfTextAtSize(addr, 5.8) <= valW) text(addr, VAL, 294, { maxW: valW });
  else {
    const words = addr.split(" ");
    let a = "";
    while (words.length && bold.widthOfTextAtSize(`${a} ${words[0]}`.trim(), 6) <= valW) a = `${a} ${words.shift()}`.trim();
    text(a, VAL, 290, { size: 6 });
    text(words.join(" "), VAL, 300, { size: 6, maxW: valW });
  }
  row("City", f.city, 313);
  row("Postal Code", f.postalCode, 332);
  row("Fax No", "", 352);
  row("Phone No.", f.phone, 371);
  row("Contact Person ( Finance )", "", 391);
  row("Ship to Party ( delivery address )", "", 418);

  text("Sales  Conditions", LBL, 487);
  row("- Terms of Payment (SAP code)", "", 506);
  row("- Sales Discount  (SAP code)", "", 525);
  row("- Penalty", "", 545);
  row("- Credit Limit", "", 564);
  text("Collection Conditions", LBL, 604);
  text("- Docs Required for Collection", LBL, 623);
  text(":  Invoice  /  Faktur Pajak  /  Original DO  /  PO /  Bill of Loading  /  Coo  /", COLON, 623);
  text("Beneficiary Certificate  /  Certificate Inspection / Copies Receipt Delevered", VAL, 642);
  text("- Date/Day  for collection", LBL, 662);
  text(":  everyday  /  ………………………….".replace(/…/g, "..."), COLON, 662);

  text("Submitted by,", LBL, 799);
  text("Approved by,", MID, 799);
  text(`( ${sign?.name || f.companyCode} )`, LBL, 915, { font: reg });
  // signature above the Sales Admin name, between "Submitted by," and the brackets
  if (sign?.img) {
    const h = px(92);
    const w = Math.min(px(190), (h * sign.img.width) / sign.img.height);
    page.drawImage(sign.img, { x: px(LBL + 8), y: top(897), width: w, height: (w * sign.img.height) / sign.img.width });
  }
  text("(", VAL, 915, { font: reg });
  text(")", 400, 915, { font: reg });
  text("(", MID, 915, { font: reg });
  text(")", 583, 915, { font: reg });
  text("Sales Admin", LBL, 934, { color: BLUE });
  text("Manager/DM", VAL, 934, { color: BLUE });
  text("GM/SBU Head", MID, 934, { color: BLUE });
  text("Note : Please attach supporting documents", LBL, 973, { font: reg, size: 7 });
}

/** Images fitted on an A4 portrait page, stacked and centred (receipt page / NPWP page). */
async function imagePage(doc: PDFDocument, imgs: PcImage[]) {
  const page = doc.addPage([W, H]);
  const M = 36;
  const gap = 16;
  const maxW = W - 2 * M;
  const avail = H - 2 * M - gap * (imgs.length - 1);
  // same scale for all: fit the width, then shrink together if the stack is too tall
  const hs = imgs.map((i) => (maxW * i.height) / i.width);
  const s = Math.min(1, avail / hs.reduce((a, b) => a + b, 0));
  const total = hs.reduce((a, b) => a + b * s, 0) + gap * (imgs.length - 1);
  let y = (H + total) / 2;
  for (let k = 0; k < imgs.length; k++) {
    const w = maxW * s;
    const h = hs[k] * s;
    y -= h;
    page.drawImage(await doc.embedJpg(imgs[k].bytes), { x: (W - w) / 2, y, width: w, height: h });
    y -= gap;
  }
}

/** Form + one page per receipt photo + one page with the NPWP card(s). `sign` = Sales Admin name (+ signature PNG). */
export async function buildFakturPajakPdf(f: FpForm, receipts: PcImage[], npwp: PcImage[], title: string, sign: { name: string; png: Uint8Array | null } | null = null): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setCreator("Store Dashboard");
  doc.setProducer("Store Dashboard");
  const reg = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const img = sign?.png ? await doc.embedPng(sign.png) : null;
  drawForm(doc.addPage([W, H]), reg, bold, f, sign ? { name: sign.name, img } : null);
  for (const r of receipts) await imagePage(doc, [r]);
  if (npwp.length) await imagePage(doc, npwp);
  return doc.save({ useObjectStreams: true });
}
