import { test } from "node:test";
import assert from "node:assert/strict";
import { productChampions } from "@/lib/domain/extra";
import type { SalesLine } from "@/types/domain";

const L = (staffName: string, lob: string | null, group: SalesLine["group"], qty: number, amount: number, extra: Partial<SalesLine> = {}): SalesLine => ({
  date: "2026-12-08", nik: null, staffName, article: "", description: "", invoice: "", amount, type: "DEVICES", brand: lob ?? "", category: "",
  group, lob, vasProvider: null, supplier: null, isChannel: false, qty, qtySource: "exact", countsInQty: true, ...extra,
});

test("champion per LOB: highest value, then qty; channels left out", () => {
  const r = productChampions([
    L("Adi", "Apple Watch", "Apple", 1, 9_000_000),
    L("Chelsy", "Apple Watch", "Apple", 2, 8_000_000),
    L("Flora", "Apple Watch", "Apple", 2, 12_000_000),
    L("Digiplus.co.id", "Apple Watch", "Apple", 5, 30_000_000, { isChannel: true }),
    L("Adi", "Samsung", "Android", 1, 5_000_000),
    L("Imam", "Oppo", "Android", 3, 9_000_000),
  ]);
  const aw = r.apple.find((c) => c.lob === "Apple Watch")!;
  assert.deepEqual(aw.top.map((x) => x.name), ["Flora", "Adi", "Chelsy"]);
  assert.equal(aw.qty, 5);
  assert.equal(aw.value, 29_000_000);
  assert.equal(r.apple.find((c) => c.lob === "Mac")!.top.length, 0);
  assert.deepEqual(r.android.map((c) => c.lob), ["Oppo", "Samsung"]);
});

test("VAS champion: Qoala and the 3 operators together as Provider", () => {
  const v = (n: string, prov: string, amount: number) => L(n, null, "VAS", 1, amount, { vasProvider: prov, countsInQty: false, type: "VAS" });
  const r = productChampions([v("Adi", "Qoala", 300_000), v("Adi", "Qoala", 200_000), v("Imam", "Qoala", 900_000), v("Flora", "Telkomsel", 100_000), v("Flora", "XL", 50_000), v("Sarah", "Indosat", 75_000)]);
  assert.deepEqual(r.vas.map((c) => c.lob), ["Qoala", "Provider"]);
  assert.equal(r.vas[0].top[0].name, "Imam");
  assert.equal(r.vas[0].qty, 3);
  assert.equal(r.vas[1].top[0].name, "Flora");
  assert.equal(r.vas[1].top[0].qty, 2);
  assert.equal(r.vas[1].value, 225_000);
});
