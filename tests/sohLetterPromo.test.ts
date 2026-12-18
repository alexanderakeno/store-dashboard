import { test } from "node:test";
import assert from "node:assert/strict";
import { activeLetters, productOk, sohLetterPromo } from "../lib/domain/sohLetterPromo";
import { cleanLetter, guessCategory } from "../lib/domain/bankPromo";
import type { ShownLetter } from "../lib/domain/sohLetterPromo";
import type { BankPromoLetter } from "../types/bankPromo";

const iphone = { apple: true, brand: "Apple", model: "iPhone 18 Pro" };
const s26 = { apple: false, brand: "Samsung", model: "Galaxy S26 Ultra" };
const oppo = { apple: false, brand: "Oppo", model: "Find X10" };

test("productOk reads the Produk column", () => {
  assert.equal(productOk("Semua produk (Android & Apple)", s26), true);
  assert.equal(productOk("Apple only", s26), false);
  assert.equal(productOk("Apple only - Digiplus", iphone), true);
  assert.equal(productOk("Android only", iphone), false);
  assert.equal(productOk("Apple & Android", s26), true);
  assert.equal(productOk("Produk Apple (termasuk iPhone 18 & iPhone Duo)", iphone), true);
  assert.equal(productOk("Oppo Find X10 Series (Rp20.999.000)", oppo), true);
  assert.equal(productOk("Oppo Find X10 Series", s26), false);
  assert.equal(productOk("iPhone 15, 16, 17, 18, Duo Series - Digiplus", iphone), true);
  assert.equal(productOk("iPhone 15, 16, 17, 18, Duo Series - Digiplus", { apple: true, brand: "Apple", model: "iPad Air 13" }), false);
  assert.equal(productOk("iPhone 18 Pro & Pro Max", { apple: true, brand: "Apple", model: "iPhone 18 Pro Max" }), true);
  assert.equal(productOk("iPhone 18 Pro & Pro Max", { apple: true, brand: "Apple", model: "iPhone 17" }), false);
});

const mk = (raw: Record<string, unknown>): BankPromoLetter => ({ ...cleanLetter(raw, "x.xlsx"), updatedAt: "", updatedBy: "" });
const bank = mk({
  title: "Merry Deals", category: "bank", ranges: [{ from: "2026-12-07", to: "2027-01-11" }],
  items: [
    { kind: "bank", provider: "BCA", name: "Direct Discount", tiers: [{ min: 3000000, max: 24999999, value: 500000 }, { min: 25000000, max: null, value: 1500000 }], products: "Semua produk" },
    { kind: "bank", provider: "BRI", name: "Direct Discount", tiers: [{ min: 20000000, max: null, value: 2000000 }], products: "Semua produk" },
    { kind: "bank", provider: "BCA", name: "Free Waive 1x", minTrx: 20000001, products: "Produk Apple" },
    { kind: "bnpl", provider: "Kredivo", name: "Disc", tiers: [{ min: 15000000, max: null, value: 150000 }], products: "Android only" },
    { kind: "bnpl", provider: "HCI", name: "True Zero", minTrx: 5000000, products: "Apple only", ranges: [{ from: "2026-01-01", to: "2026-12-31" }] },
  ],
});
const brandL = mk({
  title: "NPI Oppo Find X10", category: "android", brand: "Oppo", ranges: [{ from: "2026-11-20", to: "2026-12-31" }],
  terms: ["Promo tidak dapat digabung dengan promo bank lain yang sedang berjalan."],
  items: [{ kind: "bank", provider: "UOB", name: "Potongan Rp2.000.000", products: "Oppo Find X10 Series" }],
});

test("sohLetterPromo: bank tiers by price, product filter, brand letters", () => {
  const ls = activeLetters([bank, brandL], "2026-12-17");
  const a = sohLetterPromo(ls, s26, 21499000);
  assert.deepEqual(a.bank[0].rows.map((r) => [r.it.provider, r.value]), [["BRI", 2000000], ["BCA", 500000]]);
  assert.deepEqual(a.bnpl.map((r) => [r.it.provider, r.value]), [["Kredivo", 150000]]);
  assert.equal(a.brand.length, 0);
  const b = sohLetterPromo(ls, iphone, 27749000);
  assert.deepEqual(b.bank[0].rows.map((r) => r.it.name), ["Direct Discount", "Direct Discount", "Free Waive 1x"]);
  assert.deepEqual(b.bnpl.map((r) => r.it.provider), ["HCI"]);
  const c = sohLetterPromo(ls, oppo, 20999000);
  assert.equal(c.brand[0].letter.title, "NPI Oppo Find X10");
  assert.equal(c.brand[0].letter.noCombine, true);
  // after the program end nothing is left
  assert.equal(activeLetters([bank, brandL], "2027-01-12").length, 0);
  // BNPL line ends 31 Dec even though the letter runs to 11 Jan
  assert.equal(sohLetterPromo(activeLetters([bank], "2027-01-02"), iphone, 27749000).bnpl.length, 0);
});

test("Apple Watch S12 / Series 12 / AW names match each other", () => {
  const w = { apple: true, brand: "Apple", model: "Apple Watch Series 12 GPS 42mm" };
  assert.equal(productOk("Apple Watch S12", w), true);
  assert.equal(productOk("AW S12, Ultra & AirPods 5", w), true);
  assert.equal(productOk("Apple Watch Series 12", { apple: true, brand: "Apple", model: "Watch S12 46mm" }), true);
  assert.equal(productOk("Apple Watch S12, Ultra & Airpods 5", { apple: true, brand: "Apple", model: "Apple Watch Ultra 3" }), true);
  assert.equal(productOk("Apple Watch S12, Ultra & Airpods 5", { apple: true, brand: "Apple", model: "AirPods 5" }), true);
  assert.equal(productOk("Apple Watch S12", { apple: true, brand: "Apple", model: "Apple Watch SE 3" }), false);
  assert.equal(productOk("Galaxy S26 Series", { apple: false, brand: "Samsung", model: "Galaxy S26 Ultra" }), true);
});

test("price-list names with ordinals: \"Apple Watch 12th\" = S12", () => {
  const w = { apple: true, brand: "Apple Watch", model: "Apple Watch 12th" };
  assert.equal(productOk("Apple Watch S12, Ultra & Airpods 5", w), true);
  assert.equal(productOk("Apple Watch S12, Ultra & Airpods 5", { apple: true, brand: "Apple Watch", model: "Apple Watch 11th" }), false);
  assert.equal(productOk("Apple Watch S12, Ultra & Airpods 5", { apple: true, brand: "AirPods", model: "AirPods 5th Gen" }), true);
});

test("Promo PO: kategori po ikut brand-nya (Oppo / Apple)", () => {
  const mk = (brand: string, products: string): ShownLetter => ({ id: brand, title: `PO ${brand}`, category: "po", brand, noCombine: false, items: [{ id: "1", kind: "bank", provider: "Benefit PO", name: "MAP Poin", scheme: "", tenor: "", tiers: [], minTrx: null, products, codes: [], ranges: [], notes: [] }] });
  const oppo = mk("Oppo", "Oppo Reno 17F");
  assert.equal(sohLetterPromo([oppo], { apple: false, brand: "OPPO", model: "OPPO RENO 17F 5G" }, 9499000).brand.length, 1);
  assert.equal(sohLetterPromo([oppo], { apple: false, brand: "Samsung", model: "Galaxy S26" }, 9499000).brand.length, 0);
  const apple = mk("Apple", "iPhone 18");
  assert.equal(sohLetterPromo([apple], { apple: true, brand: "iPhone", model: "iPhone 18" }, 15000000).brand.length, 1);
  assert.equal(guessCategory("PO Huawei MatePad Air Z", []), "po");
  assert.equal(guessCategory("Pre-Order Oppo Reno 17", []), "po");
});
