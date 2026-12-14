import { test } from "node:test";
import assert from "node:assert/strict";
import { assembleSamsungPptx, cleanAiSection, pptxSections, chunks } from "../lib/parsers/samsungPptx";
import { kindOfSheet } from "../lib/parsers/samsungPromo";
import { etpPromos, variantPromo } from "../lib/domain/samsungPromo";
import type { SamsungPromo } from "../types/samsungPromo";

const D = { from: "2026-12-01", to: "2026-12-31" };
const B = { from: "2026-12-11", to: "2026-12-22" };
// what the AI answers for the pictures of two sections of "List Promo Samsung Per 1-31 Desember 2026"
const aSeries = cleanAiSection({
  rows: [
    { no: 32, product: "GALAXY A57 5G", type: "ADDITIONAL CASHBACK", value: "500.000", code: "BR via ETP", period: "11 - 14 Desember 2026", details: "Berlaku untuk all capacity" },
    { no: 32, product: "GALAXY A08", type: "ADDITIONAL CASHBACK", value: 150000, code: "BR via ETP", period: "11 – 14 Desember 2026", details: "Berlaku untuk all capacity" },
  ],
}, "PROMO ADDITIONAL CASHBACK GALAXY A SERIES (LAST CHANCE)", 2026);
const fe = cleanAiSection({
  rows: [
    { no: 1, product: "GALAXY S26 FE 8/256GB", type: "Cashback", value: 0, code: "BR via ETP", period: "1 - 31 Desember 2026", ranges: [D], details: "Semua promo dapat digabungkan dalam 1x transaksi" },
    { no: 1, product: "GALAXY S26 FE 8/256GB", type: "Trade In", value: 1250000, code: "TR26FE1250", period: "1 - 31 Desember 2026", ranges: [D] },
    { no: 1, product: "GALAXY S26 FE 8/256GB", type: "PWP", value: 750000, code: "PWP26FE750", ranges: [D] },
    { no: 1, product: "GALAXY S26 FE 8/256GB", type: "ADDITIONAL PWP BOOSTER", value: 250000, code: "PWP26FEB250", ranges: [B] },
    { no: 2, product: "GALAXY S26 FE 8/512GB", type: "PWP", value: 750000, code: "PWP26FE750", ranges: [D] },
    { no: 2, product: "GALAXY S26 FE 8/512GB", type: "ADDITIONAL PWP BOOSTER", value: 250000, code: "PWP26FEB250", ranges: [B] },
  ],
  sheets: [
    { name: "TRADE IN - GALAXY S26 FE", period: "1 - 31 DESEMBER 2026", notes: ["Minimal 1 unit device lama bernilai trade in Rp1 juta."], articles: [["SSUSM-S741BZVCXID", "GALAXY S26 FE 8/256GB BLUEBERRY", 1250000, "TR26FE1250"], ["ssusm-s741bzkcxid ", "GALAXY S26 FE 8/256GB GRAPHITE", 1250000, "TR26FE1250"], ["not a code", "x", 1, "X"]] },
    { name: "PWP - GALAXY S26 FE", ranges: [D], notes: ["C. Maks 4 unit barang PWP."], articles: [["SSUSM-S741BZVCXID", "GALAXY S26 FE 8/256GB BLUEBERRY", 750000, "PWP26FE750"], ["SSUSM-S741BZVHXID", "GALAXY S26 FE 8/512GB BLUEBERRY", 750000, "PWP26FE750"]] },
    { name: "ADDITIONAL PWP BOOSTER - GALAXY S26 FE", ranges: [D], articles: [["SSUSM-S741BZVCXID", "GALAXY S26 FE 8/256GB BLUEBERRY", 250000, "PWP26FEB250"]] },
  ],
  pairs: [{ sheet: "pasangan", items: [["SSUSM-X840NZADXID", "GALAXY TAB S12 PLUS WIFI 12GB/256GB GRAY"], ["SSUSM-L340NZEAXSE", "GALAXY WATCH 9 40MM BEIGE"]] }],
}, "PROMO SAMSUNG GALAXY S26 FE (ADDITIONAL PWP BOOSTER)", 2026);

const payload = assembleSamsungPptx([aSeries, fe], { title: "List Promo", source: "x.pptx", cover: "PERIOD: 1 – 31 DECEMBER 2026", year: 2026 });

test("summary rows: ETP cashback one per product with value, others grouped per code", () => {
  assert.equal(aSeries.rows[1].ranges[0].from, "2026-12-11", "en dash period parsed");
  const etp = payload.programs.filter((p) => /ETP/.test(p.mechanism));
  assert.equal(etp.length, 3);
  assert.equal(etp[0].name, "GALAXY A57 5G");
  assert.equal(etp[0].value, 500000);
  const pwp = payload.programs.find((p) => p.codes.includes("PWP26FE750"))!;
  assert.equal(pwp.name, "GALAXY S26 FE 8/256GB / GALAXY S26 FE 8/512GB");
});

test("detail sheets: kinds, codes, booster period from summary, pairs to the PWP sheet", () => {
  assert.equal(payload.articles.filter((a) => a.sheet === "TRADE IN - GALAXY S26 FE").length, 2);
  assert.equal(kindOfSheet("ADDITIONAL PWP BOOSTER - GALAXY S26 FE"), "PWP");
  assert.equal(kindOfSheet("ADDITIONAL TRADE IN BOOSTER - Z FLIP 8"), "TAMBAHAN TRADE IN");
  const booster = payload.articles.find((a) => a.code === "PWP26FEB250")!;
  assert.deepEqual(booster.ranges, [B]);
  assert.equal(payload.pairs.length, 2);
  assert.ok(payload.pairs.every((p) => p.sheet === "PWP - GALAXY S26 FE"));
  assert.ok(payload.sheets.every((s) => s.program != null));
});

test("SOH / price list: S26 FE gets trade in + PWP with booster; A57 gets ETP cashback value", () => {
  const promo: SamsungPromo = {
    title: "", source: "", updatedAt: "", updatedBy: "", warnings: [],
    programs: payload.programs,
    articles: payload.articles.map((a) => ({ ...a, kind: kindOfSheet(a.sheet) })),
    pairs: payload.pairs,
    sheets: payload.sheets.map((s) => ({ ...s, kind: kindOfSheet(s.name) })),
  };
  const vp = variantPromo("GALAXY S26 FE 8/256GB", promo, "2026-12-14", "QF10")!;
  assert.equal(vp.cash.total, 1250000);
  assert.equal(vp.pwp, 1000000);
  assert.equal(variantPromo("GALAXY S26 FE 8/256GB", promo, "2026-12-23", "QF10")!.pwp, 750000, "booster over after 22 Dec");
  const etp = etpPromos("GALAXY A57 5G 8/256GB", promo.programs, "2026-12-14", "QF10");
  assert.equal(etp.length, 1);
  assert.equal(etp[0].value, 500000);
  assert.equal(etpPromos("GALAXY A57 5G 8/256GB", promo.programs, "2026-12-15", "QF10").length, 0, "gone after its period");
});

test("sections split on PROMO title slides", () => {
  const img = (p: string) => ({ path: p, x: 0, y: 0, w: 1, h: 1 });
  const { cover, sections } = pptxSections([
    { no: 1, text: "Promo Samsung desember 2026\nPERIOD: 1 – 31 DECEMBER 2026", images: [] },
    { no: 2, text: "PROMO / SAMSUNG GALAXY S26 FE", images: [img("a")] },
    { no: 3, text: "", images: [img("b"), img("c")] },
    { no: 4, text: "PROMO / SAMSUNG GALAXY TAB S12", images: [img("d")] },
    { no: 5, text: "THANK YOU!", images: [] },
  ]);
  assert.match(cover, /PERIOD/);
  assert.deepEqual(sections.map((s) => s.images), [["a", "b", "c"], ["d"]]);
  assert.deepEqual(chunks([1, 2, 3, 4, 5, 6, 7], 5), [[1, 2, 3, 4, 5], [6, 7]]);
});
