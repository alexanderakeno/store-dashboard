import { test } from "node:test";
import assert from "node:assert/strict";
import { SO_SPV, soBrands, soFileName, soPick } from "../lib/domain/soForm";
import { buildSoPdf } from "../lib/soFormPdf";
import { PDFDocument } from "pdf-lib";
import { parsePicAcc } from "../lib/parsers/extras";
import type { AccRow } from "../lib/domain/accPrice";

const r = (brand: string, article: string, qty: number, price: number | null = 100000, description = `${brand} ${article}`): AccRow => ({ article, description, brand, category: "Aksesoris", qty, price, srp: null, current: null, remark: "", src: "list" });
const rows = [r("UNIQ", "UNQ1", 3), r("UNIQ", "UNQ2", 2), r("Samsung", "SSU1", 4), r("Samsung", "SSU0", 0), r("QOALA", "QOA1", 9), r("Mutural", "MTR1", 1, null)];
const meta = { store: "QF10", sohDate: "08/12/2026", printed: "08/12/2026 10.00" };

test("SO form: brands with stock (no Qoala), most pcs first, PIC by brand case-insensitive", () => {
  const b = soBrands(rows, { UNIQ: "Elvina", SAMSUNG: "Flora" });
  assert.deepEqual(b.map((x) => [x.brand, x.pic, x.articles, x.qty]), [["UNIQ", "Elvina", 2, 5], ["Samsung", "Flora", 1, 4], ["Mutural", "", 1, 1]]);
});

test("SO form: pick one brand, one PIC's brands or all", () => {
  const one = soPick(rows, { UNIQ: "Elvina" }, { brand: "uniq" });
  assert.deepEqual([one.title, one.brands.length, one.brands[0].items.map((x) => x.article)], ["UNIQ", 1, ["UNQ1", "UNQ2"]]);
  assert.deepEqual(soPick(rows, { UNIQ: "Elvina", MUTURAL: "Elvina", SAMSUNG: "Flora" }, { pic: "elvina" }).brands.map((x) => x.brand), ["UNIQ", "Mutural"]);
  assert.equal(soPick(rows, null, {}).brands.length, 3);
  assert.equal(soPick(rows, null, { brand: "NOPE" }).brands.length, 0);
  assert.equal(soFileName("PIC Elvina", "2026-12-08"), "SO-ACC_PIC-Elvina_20261208.pdf");
  assert.equal(SO_SPV, "Alexander Akeno H");
});

test("SO form PDF: summary + brand pages, long lists continue on more pages, odd characters are safe", async () => {
  const many = Array.from({ length: 120 }, (_, i) => r("UNIQ", `UNQ${i}`, 1, 99000, `UNIQ Case iPhone 17 Pro Max “Clear” MagSafe 🙂 very long description number ${i} with extra words`));
  const pdf = await buildSoPdf(soPick([...many, ...rows], null, {}).brands, "Semua Brand", meta);
  assert.ok(Buffer.from(pdf).toString("latin1").startsWith("%PDF-"));
  const pages = (await PDFDocument.load(pdf)).getPageCount();
  assert.ok(pages >= 5, `pages ${pages}`);
});

test("PIC ACC tab: brand → PIC from the header with Brand / PIC", () => {
  const grid = [["PIC ACC – STOCK AKSESORIS"], [], ["No", "Brand", "Jumlah Artikel", "Qty SOH", "Qty Sold Des", "Nilai", "Kontribusi", "PIC"], ["1", "UNIQ", "227", "477", "", "", "", "Elvina "], ["2", "Samsung", "59", "243", "", "", "", ""], ["", "TOTAL", "", "", "", "", "", "x"]];
  assert.deepEqual(parsePicAcc(grid), { UNIQ: "Elvina" });
  assert.equal(parsePicAcc([["a", "b"]]), null);
});
