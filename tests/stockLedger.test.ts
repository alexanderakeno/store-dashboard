import { test } from "node:test";
import assert from "node:assert/strict";
import { buildLedger, movements, outNotSales, perArticle, summarize, filterRows, categoryOf } from "@/lib/domain/stockLedger";

const A = "SSUGP-PTU024DYQWQ";
const B = "APPMJXR4ID/A";
const hist = {
  snapshots: [
    { date: "2026-11-21", qty: { [A]: 6, [B]: 3 } },
    { date: "2026-11-26", qty: { [A]: 3, [B]: 2 } },
    { date: "2026-12-06", qty: { [A]: 2, [B]: 10 } },
  ],
  names: { [A]: { category: "Accessories", description: "TRAVEL ADAPTER 25W TYPE C WHITE" }, [B]: { category: "iPhone", description: "IPHONE 18 PRO MAX 256GB BURGUN" } },
};
const sold = [
  { date: "2026-11-25", article: A, description: "TRAVEL ADAPTER", qty: 1 },
  { date: "2026-12-05", article: A, description: "TRAVEL ADAPTER", qty: 1 },
  { date: "2026-11-22", article: B, description: "IPHONE", qty: 1 },
  { date: "2026-12-03", article: B, description: "IPHONE", qty: 2 },
  { date: "2026-12-04", article: B, description: "IPHONE", qty: -1 }, // customer return
  { date: "2026-12-07", article: A, description: "TRAVEL ADAPTER", qty: 1 }, // after the last SOH
  { date: "2026-12-07", article: "TSL-XYZ", description: "TELKOMSEL", qty: 1 }, // not stock
];

test("ledger from SOH history + sales: unexplained change = stok masuk / keluar bukan sales", () => {
  const rows = buildLedger(hist, sold, "2026-12-08");
  const a = rows.filter((r) => r.article === A).map((r) => [r.date, r.open, r.mv.masuk, r.mv.sales, r.mv.keluar, r.close]);
  assert.deepEqual(a, [
    ["2026-11-25", 6, 0, -1, -2, 3], // 6 - 1 sold = 5, SOH next day says 3 → 2 left without a sale
    ["2026-12-05", 3, 0, -1, 0, 2],
    ["2026-12-07", 2, 0, -1, 0, 1], // no closing SOH yet
  ]);
  const b = rows.filter((r) => r.article === B).map((r) => [r.date, r.open, r.mv.masuk, r.mv.sales, r.mv.keluar, r.close]);
  assert.deepEqual(b, [
    ["2026-11-22", 3, 0, -1, 0, 2],
    ["2026-12-03", 2, 0, -2, 0, 0],
    ["2026-12-04", 0, 0, 1, 0, 1],
    ["2026-12-05", 1, 9, 0, 0, 10], // SOH 06/12 = 10 → 9 came in
  ]);
  assert.ok(!rows.some((r) => r.article === "TSL-XYZ"));
  const m = movements(rows);
  assert.equal(m.filter(outNotSales).length, 1);
  const s = summarize(rows);
  assert.deepEqual([s.open, s.close, s.byKind.masuk, s.byKind.sales, s.byKind.keluar, s.outNotSales], [9, 11, 9, -5, -2, 2]);
  assert.equal(perArticle(rows)[0].article, A);
  const dec = filterRows(rows, { from: "2026-12-01", to: "2026-12-31", q: "iphone" });
  assert.equal(dec.length, 3);
  assert.equal(categoryOf(A, new Map([[A, "Accessories"]])), "Accessories");
  assert.equal(categoryOf("SSU-X", new Map()), "Samsung");
});

test("one SOH only: the sales after it, no unexplained change", () => {
  const rows = buildLedger({ snapshots: [hist.snapshots[0]], names: hist.names }, sold, "2026-11-30");
  assert.deepEqual(rows.map((r) => [r.article, r.date, r.close]), [[B, "2026-11-22", 2], [A, "2026-11-25", 5]]);
  assert.equal(summarize(rows).outNotSales, 0);
});

test("before the first SOH: sales from the first data day, stock counted back (estimate)", () => {
  const early = [{ date: "2026-11-10", article: A, description: "TRAVEL ADAPTER", qty: 2 }, { date: "2026-11-15", article: "APPOLD1ID/A", description: "IPHONE 15 128GB", qty: 1 }, ...sold];
  const rows = buildLedger(hist, early, "2026-12-08");
  const a = rows.filter((r) => r.article === A && r.est).map((r) => [r.date, r.open, r.mv.sales, r.close]);
  assert.deepEqual(a, [["2026-11-10", 8, -2, 6]]); // SOH 21/11 = 6 → 8 before the sale on 10/11
  const old = rows.filter((r) => r.article === "APPOLD1ID/A");
  assert.deepEqual(old.map((r) => [r.date, r.open, r.close, r.est]), [["2026-11-15", 1, 0, true]]); // sold out before the first SOH
  assert.ok(!rows.some((r) => r.est && r.date >= "2026-11-21"));
});
