import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parseStockLedgerPdf } from "@/lib/parsers/stockLedger";
import { mergeLedger, movements, outNotSales, perArticle, summarize, filterRows, categoryOf } from "@/lib/domain/stockLedger";
import type { PdfText } from "@/lib/parsers/soh";

const texts = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/stockLedger.texts.json"), "utf8")) as PdfText[];

test("Stock Ledger Report PDF: period, rows, movement columns", () => {
  const r = parseStockLedgerPdf(texts);
  assert.equal(r.from, "2026-11-07");
  assert.equal(r.to, "2026-12-17");
  assert.deepEqual(r.warnings, []);
  assert.equal(r.rows.length, 5);
  const [a, b, c, d, e] = r.rows;
  assert.equal(a.article, "SSUGP-PTU024DYQWQ");
  assert.equal(a.name, "TRAVEL ADAPTER 25W TYPE C WHITE");
  assert.equal(a.lot, "L001");
  assert.deepEqual([a.date, a.open, a.mv.transfer, a.close], ["2026-11-21", 6, -2, 4]);
  assert.deepEqual([b.date, b.mv.sales, b.close], ["2026-11-25", -1, 3]);
  assert.deepEqual([c.date, c.mv.recdPo, c.close], ["2026-11-27", 1, 4]);
  assert.deepEqual([d.mv.transfer, d.mv.sales, d.close], [-1, -1, 2]);
  assert.deepEqual([e.date, e.mv.take, e.close], ["2026-12-09", -2, 0]);
});

test("movements, running balance and stock out not from sales", () => {
  const rows = parseStockLedgerPdf(texts).rows;
  const m = movements(rows);
  assert.equal(m.length, 6);
  assert.deepEqual(m.map((x) => [x.date, x.col, x.qty, x.after]).reverse(), [
    ["2026-11-21", "transfer", -2, 4],
    ["2026-11-25", "sales", -1, 3],
    ["2026-11-27", "recdPo", 1, 4],
    ["2026-12-05", "transfer", -1, 3],
    ["2026-12-05", "sales", -1, 2],
    ["2026-12-09", "take", -2, 0],
  ]);
  assert.equal(m.filter(outNotSales).length, 3);
  const s = summarize(rows);
  assert.deepEqual([s.open, s.close, s.byKind.sales, s.byKind.terima, s.byKind.transfer, s.byKind.take, s.outNotSales], [6, 0, -2, 1, -3, -2, 5]);
  assert.equal(perArticle(rows)[0].outNotSales, 5);
  const dec = filterRows(rows, { from: "2026-12-01", to: "2026-12-31", q: "adapter white" });
  assert.equal(dec.length, 2);
  assert.deepEqual([summarize(dec).open, summarize(dec).close], [4, 0]);
});

test("an import replaces its period for its articles only", () => {
  const rows = parseStockLedgerPdf(texts).rows;
  const other = { ...rows[0], article: "APPMJXR4ID/A", name: "IPHONE" };
  const fresh = [{ ...rows[4], close: 1, mv: { ...rows[4].mv, take: -1 } }];
  const out = mergeLedger([...rows, other], fresh, "2026-12-01", "2026-12-31");
  assert.equal(out.length, 5); // Nov rows (3) + other brand + the new Dec row; old Dec rows replaced
  assert.ok(out.some((r) => r.article === "APPMJXR4ID/A"));
  assert.equal(out.filter((r) => r.date >= "2026-12-01" && r.article === "SSUGP-PTU024DYQWQ").length, 1);
  assert.equal(categoryOf("SSUGP-PTU024DYQWQ", new Map()), "Samsung");
  assert.equal(categoryOf("X", new Map([["X", "iPhone"]])), "iPhone");
});
