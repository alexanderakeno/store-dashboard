import { test } from "node:test";
import assert from "node:assert/strict";
import { soBrands, soFileName, soFormWorkbook } from "../lib/domain/soForm";
import { buildXlsx, crc32, sheetNames } from "../lib/xlsx/write";
import { parsePicAcc } from "../lib/parsers/extras";
import type { AccRow } from "../lib/domain/accPrice";

const r = (brand: string, article: string, qty: number, price: number | null = 100000): AccRow => ({ article, description: `${brand} ${article}`, brand, category: "Aksesoris", qty, price, srp: null, current: null, remark: "", src: "list" });
const rows = [r("UNIQ", "UNQ1", 3), r("UNIQ", "UNQ2", 2), r("Samsung", "SSU1", 4), r("Samsung", "SSU0", 0), r("QOALA", "QOA1", 9), r("Mutural", "MTR1", 1, null)];
const meta = { store: "QF10", sohDate: "08/12/2026", printed: "08/12/2026 10.00" };

test("SO form: brands with stock (no Qoala), most pcs first, PIC by brand case-insensitive", () => {
  const b = soBrands(rows, { UNIQ: "Elvina", SAMSUNG: "Flora" });
  assert.deepEqual(b.map((x) => [x.brand, x.pic, x.articles, x.qty]), [["UNIQ", "Elvina", 2, 5], ["Samsung", "Flora", 1, 4], ["Mutural", "", 1, 1]]);
});

test("SO form: one brand → one sheet with Qty Fisik input and Selisih formula", () => {
  const wb = soFormWorkbook(rows, { UNIQ: "Elvina" }, meta, { brand: "uniq" });
  assert.equal(wb.sheets.length, 1);
  assert.equal(wb.title, "UNIQ");
  const s = wb.sheets[0];
  const head = s.rows[4] as string[];
  assert.deepEqual(head.slice(5, 8), ["Qty Sistem", "Qty Fisik", "Selisih"]);
  assert.deepEqual(s.rows[5][7], { f: 'IF(G6="","",G6-F6)', s: 4 });
  assert.deepEqual(s.rows[7][5], { f: "SUM(F6:F7)", s: 6 });
  assert.equal(soFileName(wb.title, "2026-12-08"), "SO-ACC_UNIQ_20261208.xlsx");
});

test("SO form: per PIC and all brands (summary sheet first)", () => {
  const pic = soFormWorkbook(rows, { UNIQ: "Elvina", MUTURAL: "Elvina", SAMSUNG: "Flora" }, meta, { pic: "elvina" });
  assert.deepEqual(pic.sheets.map((x) => x.name), ["Ringkasan", "UNIQ", "Mutural"]);
  const all = soFormWorkbook(rows, null, meta, {});
  assert.deepEqual(all.sheets.map((x) => x.name), ["Ringkasan", "UNIQ", "Samsung", "Mutural"]);
  assert.equal(soFormWorkbook(rows, null, meta, { brand: "NOPE" }).sheets.length, 0);
});

test("xlsx: valid zip (signatures, CRC) and safe sheet names", () => {
  const z = buildXlsx(soFormWorkbook(rows, null, meta, {}).sheets);
  assert.equal(new DataView(z.buffer).getUint32(0, true), 0x04034b50);
  assert.equal(new DataView(z.buffer).getUint32(z.length - 22, true), 0x06054b50);
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  assert.deepEqual(sheetNames(["A/B", "a b", "X".repeat(40)]), ["A B", "a b 2", "X".repeat(31)]);
});

test("PIC ACC tab: brand → PIC from the header with Brand / PIC", () => {
  const grid = [["PIC ACC – STOCK AKSESORIS"], [], ["No", "Brand", "Jumlah Artikel", "Qty SOH", "Qty Sold Des", "Nilai", "Kontribusi", "PIC"], ["1", "UNIQ", "227", "477", "", "", "", "Elvina "], ["2", "Samsung", "59", "243", "", "", "", ""], ["", "TOTAL", "", "", "", "", "", "x"]];
  assert.deepEqual(parsePicAcc(grid), { UNIQ: "Elvina" });
  assert.equal(parsePicAcc([["a", "b"]]), null);
});
