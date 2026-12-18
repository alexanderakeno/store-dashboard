import { test } from "node:test";
import assert from "node:assert/strict";
import { samsungPromoGrids, rangesText } from "@/lib/domain/samsungPromoExcel";
import { parseSamsungPromo } from "@/lib/parsers/samsungPromo";

const promo = {
  title: "List Promo Samsung Desember 2026",
  programs: [
    { no: 1, type: "PWP", name: "Galaxy Z Fold 8", mechanism: "Potongan PWP", period: "1 Des 2026 - 13 Jan 2027", ranges: [{ from: "2026-12-01", to: "2027-01-13" }], combine: "Bisa digabung", stores: [], codes: ["PWPFFB250"], value: 0 },
  ],
  articles: [
    { sheet: "PWP - GALAXY FOLDABLE SERIES ADDITIONAL BOOSTER LONG NAME", kind: "PWP" as const, article: "SSUSM-F971BLVDXID", description: "SAMSUNG Z FOLD 8 12/256GB LAVENDER", value: 250000, code: "PWPFFB250", normal: null, ranges: [{ from: "2026-12-11", to: "2026-12-22" }], stores: [] },
    { sheet: "PWP - GALAXY FOLDABLE SERIES ADDITIONAL BOOSTER LONG NAME", kind: "PWP" as const, article: "SSUSM-F971BZKDXID", description: "SAMSUNG Z FOLD 8 12/256GB GRAPHITE", value: 250000, code: "PWPFFB250", normal: null, ranges: [{ from: "2026-12-11", to: "2026-12-22" }], stores: [] },
  ],
  pairs: [{ sheet: "PWP - GALAXY FOLDABLE SERIES ADDITIONAL BOOSTER LONG NAME", article: "SSUSM-R530NZAAXSE", description: "GALAXY BUDS 3 SILVER" }],
  sheets: [{ name: "PWP - GALAXY FOLDABLE SERIES ADDITIONAL BOOSTER LONG NAME", kind: "PWP" as const, program: 1, ranges: [{ from: "2026-12-01", to: "2027-01-13" }], notes: ["Syarat: berlaku di semua store"] }],
};

test("rangesText crosses the year", () => {
  assert.equal(rangesText([{ from: "2026-12-01", to: "2027-01-13" }]), "1 DESEMBER - 13 JANUARI 2027");
  assert.equal(rangesText([{ from: "2026-12-11", to: "2026-12-22" }]), "11 - 22 DESEMBER 2026");
});

test("Samsung promo → Excel grids → importer gives the same promo", () => {
  const grids = samsungPromoGrids(promo);
  assert.ok(grids.every((g) => g.name.length <= 31));
  const r = parseSamsungPromo(grids, { title: promo.title });
  assert.equal(r.programs.length, 1);
  assert.deepEqual(r.programs[0].codes, ["PWPFFB250"]);
  assert.deepEqual(r.programs[0].ranges, [{ from: "2026-12-01", to: "2027-01-13" }]);
  assert.equal(r.articles.length, 2);
  assert.equal(r.articles[0].value, 250000);
  assert.equal(r.articles[0].code, "PWPFFB250");
  assert.equal(r.articles[0].kind, "PWP");
  assert.deepEqual(r.articles[0].ranges, [{ from: "2026-12-11", to: "2026-12-22" }]);
  assert.equal(r.pairs.length, 1);
  assert.equal(r.pairs[0].article, "SSUSM-R530NZAAXSE");
  assert.equal(r.sheets[0].program, 1);
  assert.deepEqual(r.sheets[0].ranges, [{ from: "2026-12-01", to: "2027-01-13" }]);
});
