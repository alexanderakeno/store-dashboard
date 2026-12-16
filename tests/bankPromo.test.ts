import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanLetter, itemHeadline, itemState, tierFor } from "../lib/domain/bankPromo";

// shape the AI returns for the "Merry Deals & Happy New Year" letter (shortened)
const raw = {
  title: "Merry Deals & Happy New Year",
  ranges: [{ from: "2026-12-07", to: "2027-01-11" }],
  terms: ["1 kartu hanya untuk 1 kali transaksi", ""],
  items: [
    { kind: "bank", provider: "BCA", name: "Direct Discount", scheme: "Potong di depan · MOP Cashback Bank", tenor: "3, 6, 12, 18 & 24 bln",
      tiers: [{ min: 5000000, max: 9999999, value: 300000 }, { min: "3,000,000", max: 4999999, value: 200000 }, { min: 25000000, max: null, value: 1500000 }],
      codes: ["bcanataru26", "-"], ranges: [{ from: "2026-12-07", to: "2027-01-03" }] },
    { kind: "bnpl", provider: "Kredivo", name: "True Zero", tiers: [], minTrx: 5000000, tenor: "12 bln", products: "Apple only", ranges: [{ from: "2026-01-01", to: "2026-12-31" }] },
    { kind: "weird", provider: "Mandiri", name: "CB by Billing", tiers: [{ min: 3000000, max: 4999999, value: 150000 }], ranges: [] },
    { provider: "", name: "kosong" },
  ],
};

test("cleanLetter normalises AI output", () => {
  const l = cleanLetter(raw, "Program Letter.pdf");
  assert.equal(l.items.length, 3);
  const bca = l.items[0];
  assert.deepEqual(bca.tiers.map((t) => t.min), [3000000, 5000000, 25000000]);
  assert.deepEqual(bca.codes, ["BCANATARU26"]);
  assert.equal(l.items[2].kind, "bank");
  assert.deepEqual(l.items[2].ranges, raw.ranges, "item without period takes the letter period");
  assert.deepEqual(l.terms, ["1 kartu hanya untuk 1 kali transaksi"]);
  assert.equal(itemHeadline(bca), "s/d Rp1,5jt · min 3jt · 3, 6, 12, 18 & 24 bln");
  assert.equal(itemHeadline(l.items[1]), "min 5jt · 12 bln");
});

test("expired lines drop out by date", () => {
  const l = cleanLetter(raw, "x.pdf");
  assert.equal(itemState(l.items[0], "2026-12-14"), "aktif");
  assert.equal(itemState(l.items[0], "2027-01-04"), "selesai");
  assert.equal(itemState(l.items[1], "2027-01-01"), "selesai");
  assert.equal(itemState(l.items[2], "2027-01-11"), "aktif");
});

test("tierFor picks the tier of an amount", () => {
  const t = cleanLetter(raw, "x.pdf").items[0].tiers;
  assert.equal(tierFor(t, 2_000_000), null);
  assert.equal(tierFor(t, 6_000_000)?.value, 300_000);
  assert.equal(tierFor(t, 30_000_000)?.value, 1_500_000);
});

import { guessCategory, brandIn } from "../lib/domain/bankPromo";

test("guessCategory: brand letters go to Android / Apple, general letters to Bank", () => {
  assert.equal(guessCategory("NPI Oppo Find X10", []), "android");
  assert.equal(guessCategory("Merry Deals Happy New Year", [{ products: "Semua produk (Android & Apple)" }, { products: "Apple only" }]), "bank");
  assert.equal(guessCategory("Launching iPhone 18", []), "apple");
  assert.equal(guessCategory("Promo Desember", [{ products: "Galaxy S26 Series" }]), "android");
  assert.equal(brandIn("Galaxy S26"), "Samsung");
});
