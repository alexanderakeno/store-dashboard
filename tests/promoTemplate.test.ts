import { test } from "node:test";
import assert from "node:assert/strict";
import { isTemplate, isoDate, letterToTemplate, parseTemplate } from "../lib/parsers/promoTemplate";
import { cleanLetter } from "../lib/domain/bankPromo";

const letter = cleanLetter({
  title: "NPI Oppo Find X10", category: "android", brand: "Oppo",
  terms: ["Hanya untuk Oppo Find X10 Series."],
  items: [
    { kind: "bank", provider: "BCA", name: "Direct Discount", tenor: "3, 6 & 12 bln", tiers: [{ min: 3000000, max: 4999999, value: 200000 }, { min: 5000000, max: null, value: 300000 }], codes: ["BCAX10"], products: "Oppo Find X10", ranges: [{ from: "2026-11-20", to: "2026-12-31" }] },
    { kind: "bnpl", provider: "Kredivo", name: "True Zero", tenor: "12 bln", minTrx: 5000000, scheme: "Bunga 0%", ranges: [{ from: "2026-11-20", to: "2026-11-30" }] },
  ],
}, "x.xlsx");

test("template round trip: export → parse gives the same letter", () => {
  const t = letterToTemplate(letter);
  const grids = { Promo: t.rows, "S&K": t.terms };
  assert.ok(isTemplate(grids));
  const back = cleanLetter(parseTemplate(grids, "Format.xlsx"), "Format.xlsx");
  assert.equal(back.title, "NPI Oppo Find X10");
  assert.equal(back.category, "android");
  assert.equal(back.brand, "Oppo");
  assert.equal(back.items.length, 2);
  assert.deepEqual(back.items[0].tiers, letter.items[0].tiers);
  assert.deepEqual(back.items[0].codes, ["BCAX10"]);
  assert.equal(back.items[1].kind, "bnpl");
  assert.equal(back.items[1].minTrx, 5000000);
  assert.deepEqual(back.terms, ["Hanya untuk Oppo Find X10 Series."]);
  assert.deepEqual(back.ranges, [{ from: "2026-11-20", to: "2026-12-31" }]);
});

test("isoDate reads Excel serials and dd/mm/yyyy", () => {
  assert.equal(isoDate(46354), "2026-11-28");
  assert.equal(isoDate("07/12/2026"), "2026-12-07");
  assert.equal(isoDate("2027-01-11"), "2027-01-11");
  assert.equal(isTemplate({ Sheet1: [["Bank", "Min. Transaksi"]] }), false);
});

test("same provider + name + tenor without tiers stay separate lines", () => {
  const H = ["Program", "Kategori", "Brand", "Jenis", "Bank / Provider", "Nama Promo", "Min Transaksi", "Maks Transaksi", "Potongan", "Tenor", "Skema", "Produk", "Kode", "Catatan", "Mulai", "Selesai"];
  const row = (code: string, scheme: string) => ["P", "Bank", "", "BNPL", "SPayLater", "Double Zero", 6000000, "", "", "12 bln", scheme, "", code, "", "2026-01-01", "2026-12-31"];
  const l = cleanLetter(parseTemplate({ Promo: [H, row("A9", "admin 9%"), row("A12", "admin 12%")] }, "x.xlsx"), "x.xlsx");
  assert.equal(l.items.length, 2);
  assert.deepEqual(l.items.map((i) => i.codes[0]), ["A9", "A12"]);
});
