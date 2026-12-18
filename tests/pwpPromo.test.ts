import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePwpPromo, pwpRanges } from "../lib/parsers/pwpPromo";
import { daysLeft, endingSoon, pwpModel, pwpPrices, pwpView, variantPwp } from "../lib/domain/pwpPromo";
import type { PwpPromo } from "../types/pwpPromo";

const HEAD = ["Digiplus Article", "Description", "Current Price Cicilan/Cash ", "Digiplus Article", "Description", "Current Price Cicilan/Cash ", "Total harga Sebelum Cashback", "PWP Redmi Pad 2 Pro dengan Aksesoris", "Harga Setelah Cashback PWP", "BR"];
const pad = {
  name: "Redmi Pad 2 Pro",
  rows: [
    ["Promo PWP Redmi Pad 2 Pro dengan Aksesoris"],
    ["No. BR", "BR 88020 V11"],
    ["Periode ", "1 Oktober - 31 Desember 2026"],
    ["Redmi Pad 2 Pro", null, null, "Aksesoris"],
    HEAD,
    ["XMI1", "REDMI PAD 2 PRO 8/256GB GRAY", 4999000, "PEN1", "REDMI SMART PEN WHITE", 699000, 5698000, 200000, 5498000, "BR 88020 V11"],
    ["XMI1", "REDMI PAD 2 PRO 8/256GB GRAY", 4999000, "PEN2", "REDMI SMART PEN WHITE", 699000, 5698000, 200000, 5498000, "BR 88020 V11"],
    ["XMI2", "REDMI PAD 2 PRO 8/256GB SILVER", 5299000, "PEN1", "REDMI SMART PEN WHITE", 699000, 5998000, 200000, 5798000, "BR 88020 V11"],
    // bundle: pen (two codes) + keyboard on the following rows, BR with a MOP code
    ["XMI1", "REDMI PAD 2 PRO 8/256GB GRAY", 4999000, "PEN1", "REDMI SMART PEN WHITE", 699000, 6397000, 500000, 5897000, "BR 88020 V11\nMOP BTS: XIAOMI100"],
    [null, null, null, "PEN2", "REDMI SMART PEN WHITE", 699000, null, null, null, null],
    [null, null, null, "KB1", "REDMI PAD 2 PRO KEYBOARD", 699000, null, null, null, null],
  ],
};
// Batam columns are skipped; the cashback header is a formula result (the sheet title)
const tab = {
  name: "Xpad 30e",
  rows: [
    ["Promo PWP Infinix Tablet dengan Keyboard"],
    ["No. BR", "BR 91345 V7"],
    ["Periode ", "17 Juli 2026 - Further"],
    [],
    ["Digiplus Article", "Description", "Current Price Cicilan/Cash ", "Batam Current Price Cicilan/Cash ", "Digiplus Article", "Description", "Current Price Cicilan/Cash ", "Batam Current Price Cicilan/Cash ", "Total harga Sebelum Cashback", "Batam Total harga Sebelum Cashback", "Promo PWP Infinix Tablet dengan Keyboard", "Batam Promo PWP Infinix Tablet dengan Keyboard", "Harga Setelah Cashback PWP", "Batam Harga Setelah Cashback PWP", "BR"],
    ["IFX1", "INFINIX XPAD 30E 8/128GB BLUE", 2999000, 2849000, "KB9", "INFINIX XPAD 20 KEYBOARD", 499000, 449000, 3498000, 3298000, 100000, 100000, 3198000, 349000, "BR 91345 V7"],
  ],
};

test("pwp parser: offers, bundles, alternative codes, Batam columns, warnings", () => {
  const r = parsePwpPromo([pad, tab, { name: "Notes", rows: [["just text"]] }], { title: "PRICE LIST PROMO PWP DIGIPLUS 13 November 2026" });
  assert.equal(r.programs.length, 2);
  const p = r.programs[0];
  assert.deepEqual([p.id, p.brand, p.br], ["redmi-pad-2-pro", "Xiaomi", "BR 88020 V11"]);
  assert.deepEqual(p.ranges, [{ from: "2026-10-01", to: "2026-12-31" }]);
  assert.equal(p.devices.length, 2);
  assert.equal(p.offers.length, 2);
  assert.deepEqual(p.offers[0].items[0].articles, ["PEN1", "PEN2"]);
  assert.deepEqual(p.offers[0].devices, [0, 1]);
  const bundle = p.offers[1];
  assert.deepEqual(bundle.items.map((i) => [i.description, i.articles]), [["REDMI SMART PEN WHITE", ["PEN1", "PEN2"]], ["REDMI PAD 2 PRO KEYBOARD", ["KB1"]]]);
  assert.deepEqual([bundle.cashback, bundle.codes], [500000, ["XIAOMI100"]]);
  const x = r.programs[1];
  assert.deepEqual([x.brand, x.offers[0].cashback, x.devices[0].price, x.offers[0].items[0].price], ["Infinix", 100000, 2999000, 499000]);
  assert.deepEqual(x.ranges, [{ from: "2026-07-17", to: "2099-12-31" }]);
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0], /Xpad 30e: 1 baris "Harga setelah cashback"/);
});

test("pwp periods", () => {
  assert.deepEqual(pwpRanges("1 November - 30 November 2026", 2026), [{ from: "2026-11-01", to: "2026-11-30" }]);
  assert.deepEqual(pwpRanges("4 November - 31 Desember 2026", 2026), [{ from: "2026-11-04", to: "2026-12-31" }]);
});

test("pwp view: price list wins, models fold colours, days left, ending soon", () => {
  const { programs } = parsePwpPromo([pad, tab], { title: "PWP 2026" });
  const promo: PwpPromo = { title: "", source: "", programs, warnings: [], updatedAt: "", updatedBy: "" };
  const prices = pwpPrices(
    [{ kind: "android", brand: "Xiaomi", series: "", name: "REDMI PAD 2 PRO 8/256GB", normal: 5299000, promo: 4799000, status: "ACTIVE", articles: ["XMI1"] }],
    [{ article: "KB1", brand: "Xiaomi", description: "KEYBOARD", category: "Keyboard", srp: 699000, current: 699000, price: 649000 }],
  );
  const v = pwpView(programs[0], prices, "2026-11-13");
  assert.deepEqual(v.models.map((m) => [m.name, m.price, m.listed, m.colors]), [["REDMI PAD 2 PRO 8/256GB", 4799000, true, ["GRAY"]], ["REDMI PAD 2 PRO 8/256GB", 5299000, false, ["SILVER"]]]);
  assert.deepEqual(v.mismatches, [{ name: "REDMI PAD 2 PRO 8/256GB", file: 4999000, list: 4799000 }]);
  assert.equal(v.offers[1].items[1].price, 649000);
  assert.deepEqual([v.state, v.end, v.daysLeft], ["aktif", "2026-12-31", 49]);
  assert.equal(daysLeft("2026-11-30", "2026-11-30"), 1);
  assert.equal(pwpView(programs[1], prices, "2026-11-13").daysLeft, null);
  assert.equal(pwpModel("INFINIX GT 50 PRO 12/512GB RED PUBG EDITION"), "INFINIX GT 50 PRO 12/512GB PUBG EDITION");
  const b = variantPwp(["XMI1"], promo, "2026-11-13", prices);
  assert.deepEqual([b.length, b[0].count, b[0].maxCashback, b[0].best?.nett], [1, 2, 500000, 499000]);
  assert.deepEqual(variantPwp(["NOPE"], promo, "2026-11-13", prices), []);
  assert.deepEqual(endingSoon(promo, "2026-12-20").map((x) => [x.id, x.daysLeft]), [["redmi-pad-2-pro", 12]]);
  assert.deepEqual(endingSoon(promo, "2026-11-13"), []);
});

test("Bundling Digimap: dua daftar, sisi utama jadi device, case iPhone hanya untuk generasinya", () => {
  const rows = [
    ["Program Bundling Digimap"],
    ["Effective date : 5 Dec - 13 January 2027"],
    ["No.BR :  96848"],
    ["ALL STORES DIGIMAP & DIGIPLUS"],
    ["Article", "Desc", "Current Price", "Bundling with :", null, "Current Price", "Total Price", "Benefit Bundling for customer", "Bundling Price for Both Items", null],
    [null, null, "Cash", "Article", "Desc", "Cash", "Cash", "Cash", "Cash", "No. BR"],
    ["APPMG6J4ID/A", "IPHONE 17 256GB BLACK", 19999000, "APPMGEV4FE/A", "IPHONE 17 SI CASE NEON", 999000, null, 900000, null, "95963 V.1"],
    ["APPMYE73ID/A", "iPhone 16 128GB Black", 18499000, "APPMA6A4FE/A", "IPHONE 16 CL CASE FAE", 199000, null, 100000, null, "96198 V.1"],
    ["APPMYE93ID/A", "iPhone 16 128GB White", 18499000, null, null, null, null, null, null, null],
    [null, null, null, "APPMXP63ID/A", "AIRPODS 4", 2249000, null, 300000, null, "97000 V.1"],
  ];
  const r = parsePwpPromo([{ name: "iPhone + Case", rows }], { title: "Bundling", year: 2026 });
  assert.equal(r.programs.length, 1);
  const p = r.programs[0];
  assert.equal(p.brand, "Apple");
  assert.deepEqual(p.ranges, [{ from: "2026-12-05", to: "2027-01-13" }]);
  assert.equal(p.devices.length, 3);
  const off = (d: string) => p.offers.find((o) => o.items[0].description === d)!;
  assert.deepEqual(off("IPHONE 17 SI CASE NEON").devices, [0]);
  assert.deepEqual(off("IPHONE 16 CL CASE FAE").devices, [1, 2]);
  assert.equal(off("AIRPODS 4").allDevices, true);
  assert.equal(off("AIRPODS 4").cashback, 300000);
  assert.equal(off("IPHONE 17 SI CASE NEON").br, "95963 V.1");
});

test("Bundling Digimap: strap di kiri, Apple Watch di kanan → watch jadi device; further notice", () => {
  const rows = [
    ["Program Bundling AW & Strap"],
    ["Effective date : 11 Nov 2026- further"],
    ["No. BR : 95968  V.1"],
    ["Article", "Desc", "Current Price", "Bundling with :", null, "Current Price", "Total Price", "Benefit Bundling for customer", "Bundling Price for Both Items"],
    [null, null, "Cash", "Article", "Desc", "Cash", "Cash", "Cash", "Cash"],
    ["APPMGQR3FE/A", "40MM GINGER SPORT BAND - REGULAR", 859000, "APPMJE74ID/A", "APPLE WATCH 12 42 SG AL NB SB SM GPS-IND", 7199000, 8058000, 100000, 7958000],
    ["APPMKU83FE/A", "APPLE WATCH 41 MIDNIGHT SP-FAE", 859000, null, null, null, null, null, null],
  ];
  const p = parsePwpPromo([{ name: "PWP AW 12 with Strap", rows }], { title: "Bundling", year: 2026 }).programs[0];
  assert.equal(p.devices[0].description, "APPLE WATCH 12 42 SG AL NB SB SM GPS-IND");
  assert.equal(p.offers.length, 2);
  assert.ok(p.offers.every((o) => o.allDevices && o.cashback === 100000));
  assert.deepEqual(p.ranges, [{ from: "2026-11-11", to: "2099-12-31" }]);
  assert.equal(pwpModel("IPHONE 17 256GB BLACK"), "IPHONE 17 256GB");
  assert.equal(pwpModel("APPLE WATCH SE 3 40 S AL S SB SM GPS-IND"), "APPLE WATCH SE 3 40");
});
