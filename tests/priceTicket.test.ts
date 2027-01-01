import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveSlot, splitPrice } from "../lib/domain/priceTicket";
import { buildPdf } from "../lib/priceTicket/pdf";
import { TICKET_TEMPLATES } from "../lib/priceTicket/templates";
import { APPLE_TEMPLATES } from "../lib/priceTicket/apple";
import { monthly } from "../lib/domain/priceTicket";
import { isTextSlot, type TextSlot } from "../types/priceTicket";
import { matchRow, nameTokens } from "../lib/domain/priceTicket";
import { GLYPHS } from "../lib/priceTicket/glyphs";
import type { PriceItem } from "../types/pricelist";
import type { TicketSlot } from "../types/priceTicket";

const row = (name: string, normal: number, promo = normal): PriceItem => ({ kind: "android", brand: "Xiaomi", series: "", name, normal, promo, status: "ACTIVE" });
const slot = (key: string, price: number, strike?: number, strikeRoom = true): TicketSlot => ({ key, label: "", canva: { price, ...(strike ? { strike } : {}) }, x: 100, top: 100, H: 50, track: 0.1, sup: { gap: 3, dy: -5, h: 30, track: 0.1 }, erase: [[40, 90, 300, 70]], maxRight: 560, strikeRoom });

test("same price as the design → keep the design", () => {
  const r = resolveSlot(slot("REDMI 15C 6/128GB", 2349000), [row("REDMI 15C 6/128GB", 2349000)]);
  assert.equal(r.status, "same");
  assert.equal(r.price, 2349000);
  assert.equal(r.strike, undefined);
});

test("promo → promo price with the normal price struck", () => {
  const r = resolveSlot(slot("XIAOMI 17 ULTRA 16/512GB", 16999000, 19999000), [row("Xiaomi 17 Ultra  16/512GB", 19999000, 17999000)]);
  assert.deepEqual([r.status, r.price, r.strike], ["updated", 17999000, 19999000]);
});

test("design promo ended → normal price, no strike", () => {
  const r = resolveSlot(slot("REDMI PAD 2 4/128GB", 2999000, 3299000), [row("REDMI PAD 2 4/128GB", 3299000)]);
  assert.deepEqual([r.status, r.price, r.strike], ["updated", 3299000, undefined]);
});

test("several rows with the same name → the one with the design's normal price", () => {
  const r = resolveSlot(slot("XIAOMI WATCH 5", 5559000), [row("XIAOMI WATCH 5", 4999000), row("XIAOMI WATCH 5", 5559000, 4299000)]);
  assert.deepEqual([r.price, r.strike], [4299000, 5559000]);
});

test("not in the price list → design price, flagged", () => {
  const r = resolveSlot(slot("REDMI NOTE 17 PRO 5G 6/256GB", 5299000, 2699000), [row("REDMI NOTE 17 PRO 5G 8/256GB", 5999000, 5799000)]);
  assert.deepEqual([r.status, r.price, r.strike], ["missing", 5299000, 2699000]);
});

test("promo without room for a strike → promo only, normal price reported", () => {
  const r = resolveSlot(slot("REDMI NOTE 17 6/128GB", 3999000, undefined, false), [row("REDMI NOTE 17 6/128GB", 3999000, 3799000)]);
  assert.deepEqual([r.price, r.strike, r.strikeDropped], [3799000, undefined, 3999000]);
});

test("splitPrice", () => {
  assert.deepEqual(splitPrice(4299000), ["4.299", ".000"]);
  assert.deepEqual(splitPrice(369000), ["369", ".000"]);
  assert.deepEqual(splitPrice(20999500), ["20.999", ".500"]);
});

test("templates: slots inside the frame, glyphs for every digit", () => {
  assert.equal(TICKET_TEMPLATES.filter((t) => t.brand === "Xiaomi").length, 29);
  assert.equal(new Set(TICKET_TEMPLATES.map((t) => t.id)).size, TICKET_TEMPLATES.length);
  for (const t of [...TICKET_TEMPLATES, ...APPLE_TEMPLATES]) {
    // a design without a price (e.g. "Coming Soon") is printed as it is and says so in its note
    assert.ok(t.slots.length > 0 || !!t.note, t.id);
    assert.ok(Math.abs(t.frame[0] / t.frame[1] - t.size[0] / t.size[1]) < 0.03, `${t.id} aspect`);
    for (const s of t.slots) {
      assert.ok(s.erase.length > 0, `${t.id} ${s.key}`);
      for (const [x, y, w, h] of s.erase) assert.ok(x >= -3 && y >= -3 && x + w <= t.frame[0] + 3 && y + h <= t.frame[1] + 3, `${t.id} ${s.key}`);
      if (isTextSlot(s)) assert.ok(s.x > 0 && s.x < s.maxRight && s.size > 10 && s.y < t.frame[1], `${t.id} ${s.key}`);
      else assert.ok(s.x > 0 && s.x < s.maxRight && s.H > 10 && s.sup.h > 5, `${t.id} ${s.key}`);
    }
  }
  for (const ch of "0123456789.") assert.ok(GLYPHS[ch]?.d, ch);
});

test("pdf: valid header, xref offsets point at objects", () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const pdf = buildPdf([{ jpeg, px: 1, py: 1 }, { jpeg, px: 1, py: 1 }], [{ w: 210, h: 297, items: [{ img: 0, x: 5, y: 48.5, w: 100, h: 100, cut: true }, { img: 1, x: 105, y: 48.5, w: 100, h: 100, cut: true }] }]);
  const s = new TextDecoder("latin1").decode(pdf);
  assert.ok(s.startsWith("%PDF-1.4"));
  assert.ok(s.trimEnd().endsWith("%%EOF"));
  const bytes = Buffer.from(pdf);
  const xref = Number(/startxref\n(\d+)/.exec(s)![1]);
  assert.equal(bytes.subarray(xref, xref + 4).toString(), "xref");
  const offs = [...bytes.subarray(xref).toString("latin1").matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  assert.equal(offs.length, 7);
  offs.forEach((o, i) => assert.equal(bytes.subarray(o, o + 10).toString("latin1").split(" ")[0], String(i + 1)));
  assert.match(s, /\/MediaBox \[0 0 595\.276 841\.89\]/);
});

test("name matching: variants, RAM+ext RAM, model words", () => {
  assert.deepEqual(nameTokens("Galaxy A57 5G 8+8/128GB"), ["A57", "5G", "8/128"]);
  assert.deepEqual(nameTokens("Galaxy Tab S12 Plus 12/256GB Wi-Fi"), ["TAB", "S12+", "12/256", "WIFI"]);
  assert.deepEqual(nameTokens("OPPO A6s 8GB + 128GB"), ["A6S", "8/128"]);
  assert.deepEqual(nameTokens("GALAXY TAB S12+ 12/256GB WIFI"), nameTokens("GALAXY TAB S12 PLUS WIFI 12GB/256GB").sort((a, b) => ["TAB", "S12+", "12/256", "WIFI"].indexOf(a) - ["TAB", "S12+", "12/256", "WIFI"].indexOf(b)));
  const rows = [row("HUAWEI WATCH GT 7 PRO 46MM", 5499000, 4999000), row("HUAWEI WATCH GT 7 46MM", 4399000, 3899000), row("REDMI NOTE 17 5G 6/128GB", 4599000)];
  assert.equal(matchRow({ key: "WATCH GT 7", canva: { price: 3899000 } }, rows)?.name, "HUAWEI WATCH GT 7 46MM");
  assert.equal(matchRow({ key: "WATCH GT 7 PRO", canva: { price: 4999000 } }, rows)?.name, "HUAWEI WATCH GT 7 PRO 46MM");
  assert.equal(matchRow({ key: "REDMI NOTE 17 6/128GB", canva: { price: 3999000 } }, rows), null);
  assert.equal(matchRow({ key: "GALAXY A57 5G 8+8/128GB", canva: { price: 1 } }, [row("SAMSUNG GALAXY A57 5G 8/128GB", 8499000)])?.normal, 8499000);
});

test("apple: monthly = price / 24 rounded down, matched in the Apple list only", () => {
  assert.equal(monthly(17499000), 729125);
  assert.equal(monthly(22249000), 927041);
  const apple = (name: string, normal: number, promo = normal) => ({ ...row(name, normal, promo), kind: "apple" as const });
  const items = [apple("iPhone 17 256GB", 20499000), apple("iPhone 17 Pro 256GB", 24999000, 22999000), row("iPhone 17 256GB", 1)];
  const t = (field: "price" | "monthly", price: number): TextSlot => ({ type: "text", key: "iPhone 17 256GB", label: "256GB", field, canva: { price }, x: 10, y: 10, size: 20, bold: false, color: "#000", suffix: "", w: 50, erase: [], maxRight: 100, strikeRoom: false });
  assert.deepEqual([resolveSlot(t("price", 17499000), items, "apple").price, resolveSlot(t("monthly", 729125), items, "apple").price], [20499000, 854125]);
  assert.equal(resolveSlot(t("monthly", 854125), items, "apple").status, "same");
  const cell = [apple("11-INCH IPAD WI-FI 128GB", 9499000, 8699000), apple("11-INCH IPAD WI-FI + CELLULAR 128GB", 12499000, 11699000)];
  assert.equal(matchRow({ key: "11-INCH IPAD WI-FI 128GB", canva: { price: 1 } }, cell, "apple")?.promo, 8699000);
  assert.equal(matchRow({ key: "11-INCH IPAD WI-FI + CELLULAR 128GB", canva: { price: 1 } }, cell, "apple")?.promo, 11699000);
});

test("apple: MacBook Neo is matched on its price list name (MBN)", () => {
  const items = [{ ...row("MBN 13/8GB/256GB", 13499000, 12999000), kind: "apple" as const }, { ...row("MBN 13/8GB/512GB", 15749000, 15249000), kind: "apple" as const }];
  const neo = APPLE_TEMPLATES.find((t) => t.name === "MacBook Neo")!;
  for (const s of neo.slots) assert.notEqual(resolveSlot(s, items, "apple").status, "missing", s.key);
});

test("paper: 8,5×6 designs print on 8,6×6,1; Oppo also as 9,5×8,5", () => {
  const small = TICKET_TEMPLATES.filter((t) => t.size[0] === 85 && t.size[1] === 60 && !/-(148x105|95x75)$/.test(t.id));
  assert.ok(small.length > 0);
  assert.ok(small.filter((t) => !t.id.endsWith("-95x85")).every((t) => t.paper?.join("x") === "86x61"));
  const tall = TICKET_TEMPLATES.filter((t) => t.id.endsWith("-95x85"));
  assert.equal(tall.length, small.filter((t) => t.brand === "Oppo" && !t.id.endsWith("-95x85")).length);
  for (const t of tall) {
    assert.deepEqual([t.brand, t.paper], ["Oppo", [95, 85]]);
    assert.ok(t.variantOf && TICKET_TEMPLATES.some((x) => x.id === t.variantOf && !x.variantOf), t.id);
  }
});

test("paper: Oppo 10×8 designs; Reno 16 series & Find X9 Ultra/Pro also 9,5×7,5 (landscape, one per model)", () => {
  const oppo = TICKET_TEMPLATES.filter((t) => t.brand === "Oppo");
  assert.deepEqual(oppo.filter((t) => t.size.join("x") === "100x80" && !t.paper).map((t) => t.name).sort(), ["Find N5", "Find X10", "Find X9 Pro", "Find X9 Ultra", "Reno 16 5G", "Reno 16F 5G", "Reno 17F 5G"]);
  assert.deepEqual(oppo.filter((t) => t.paper?.join("x") === "95x75").map((t) => t.name).sort(), ["Find X9 Pro", "Find X9 Ultra", "Find X9 Ultra + Teleconverter", "Reno 16 5G", "Reno 16 Pro 5G", "Reno 16F 5G", "Reno 17F 5G"]);
  for (const t of oppo.filter((x) => x.paper?.join("x") === "95x75")) {
    // one extra size on the model's card; the design fills the paper (≤ 5 mm white above/below or at the sides)
    assert.ok(t.variantOf && TICKET_TEMPLATES.some((x) => x.id === t.variantOf && !x.variantOf), t.id);
    const [pw, ph] = t.paper!;
    const k = Math.min(pw / t.size[0], ph / t.size[1]);
    assert.ok(pw - t.size[0] * k <= 10 && ph - t.size[1] * k <= 10, t.id);
  }
  // the 9,5×7,5 of Reno 16 / 16F and Find X9 Ultra / Pro comes from their 10×8 design
  for (const id of ["oppo-36-95x75", "oppo-37-95x75", "oppo-44-95x75", "oppo-40-95x75", "oppo-41-95x75"]) assert.deepEqual(TICKET_TEMPLATES.find((t) => t.id === id)?.size, [100, 80], id);
});

test("paper: Motorola 15×9,5 designs print on 15×11", () => {
  const m = TICKET_TEMPLATES.filter((t) => t.size[0] === 150 && t.size[1] === 95);
  assert.ok(m.length > 0);
  assert.ok(m.every((t) => t.paper?.join("x") === "150x110"));
});

test("paper: Infinix Hot 70 also as 10,5×6,5 (its 15×12 design shrunk)", () => {
  const v = TICKET_TEMPLATES.find((t) => t.id === "infinix-04-105x65")!;
  assert.deepEqual([v.name, v.paper, v.variantOf, v.size], ["Hot 70", [105, 65], "infinix-04", [150, 120]]);
});

test("cicilan slot (per 12): selling price / 12, never struck", () => {
  const s = { ...slot("HUAWEI PURA 90S PRO 12/512GB", 1333250), per: 12 };
  const rows = [row("HUAWEI PURA 90S PRO 12/512GB", 16999000, 15499000)];
  assert.deepEqual([resolveSlot(s, rows).price, resolveSlot(s, rows).strike, resolveSlot(s, rows).status], [1291583, undefined, "updated"]);
  assert.equal(resolveSlot(s, [row("HUAWEI PURA 90S PRO 12/512GB", 15999000)]).status, "same");
  // the new designs find their rows: FreeClip (listed as a gift row), Amazfit, Buds Core
  const tpl = (id: string) => TICKET_TEMPLATES.find((t) => t.id === id)!;
  assert.equal(matchRow(tpl("huawei-17").slots[0], [row("GIFT HUAWEI FREECLIP 2", 2599000)])?.name, "GIFT HUAWEI FREECLIP 2");
  assert.equal(matchRow(tpl("amazfit-02").slots[0], [row("AMAZFIT ACTIVE MAX", 2899000, 2799000), row("AMAZFIT ACTIVE", 1499000)])?.name, "AMAZFIT ACTIVE MAX");
  assert.equal(matchRow(tpl("amazfit-01").slots[0], [row("AMAZFIT BIP 6", 1399000), row("AMAZFIT BIP MAX", 1799000)])?.name, "AMAZFIT BIP MAX");
  assert.equal(matchRow(tpl("samsung-18").slots[0], [row("GALAXY BUDS CORE", 799000), row("GALAXY BUDS 4", 2999000)])?.name, "GALAXY BUDS CORE");
});

test("every Oppo ticket also prints at the Apple size (14,8×10,5), from its 8,5×6 design when there is one", () => {
  const oppo = TICKET_TEMPLATES.filter((t) => t.brand === "Oppo");
  const cards = new Set(oppo.map((t) => t.variantOf ?? t.id));
  const a6 = oppo.filter((t) => t.paper?.[0] === 148 && t.paper?.[1] === 105);
  assert.equal(a6.length, cards.size);
  assert.ok(a6.filter((t) => t.size[0] === 85).length >= cards.size - 2); // Find X10 and one more have no 8,5×6 design
});

test("audit: MatePad SE 11\" (2026 rows) and Galaxy Tab S10 Lite templates find their price list rows", () => {
  const rows = [
    row('HUAWEI MATEPAD SE 11" 4/128GB 2026', 3599000),
    row('HUAWEI MATEPAD SE 11" 8/128GB 2026', 4299000),
    row('HUAWEI MATEPAD SE 11"', 2999000),
    row("GALAXY TAB S10 LITE 6/128GB WIFI", 6499000, 6299000),
    row("GALAXY TAB S10 LITE 6/128GB WIFI BUNDLING", 6999000),
  ];
  const tpl = (id: string) => TICKET_TEMPLATES.find((t) => t.id === id)!;
  const names = (id: string) => tpl(id).slots.map((s) => matchRow(s, rows)?.name ?? null);
  assert.deepEqual(names("huawei-01"), ['HUAWEI MATEPAD SE 11" 4/128GB 2026', 'HUAWEI MATEPAD SE 11" 8/128GB 2026']);
  assert.equal(names("samsung-10")[0], "GALAXY TAB S10 LITE 6/128GB WIFI");
});

test("audit: Samsung instalments follow the price of their variant", () => {
  const tpl = (id: string) => TICKET_TEMPLATES.find((t) => t.id === id)!;
  for (const n of ["01", "04", "09", "11", "12", "13", "20", "21", "22", "23", "24", "25", "26", "29"]) {
    const t = tpl(`samsung-${n}`);
    const per = t.slots.filter((s) => !isTextSlot(s) && s.per) as TicketSlot[];
    assert.ok(per.length > 0, t.id);
    for (const s of per) {
      assert.ok(t.slots.some((x) => !isTextSlot(x) && !x.per && x.key === s.key), `${t.id} ${s.key}: linked price`);
      assert.ok(s.x < s.maxRight && s.H > 10 && s.sup.h > 5, t.id);
    }
  }
  const s26 = tpl("samsung-11").slots.filter((s) => !isTextSlot(s) && s.per);
  assert.deepEqual(s26.map((s) => resolveSlot(s, [row("GALAXY S26 12/256GB", 16499000, 14499000), row("GALAXY S26 12/512GB", 19499000)]).price), [604125, 812458]);
});

test("audit: iPhone 16 full price sits in the price column, clear of the spec list; MacBook Neo keeps its heading", () => {
  const t = APPLE_TEMPLATES.find((x) => x.name === "iPhone 16")!;
  const price = t.slots[1] as TextSlot;
  assert.ok(price.y < 340 && price.x > 1200);
  const neo = APPLE_TEMPLATES.find((x) => x.name === "MacBook Neo")!;
  assert.ok(neo.slots[0].erase[0][1] >= 200);
  // the two iPhone 18 Pro price groups print their own colours
  for (const n of ["iPhone 18 Pro", "iPhone 18 Pro Max"]) assert.equal(new Set(APPLE_TEMPLATES.filter((x) => x.name.startsWith(`${n} (`)).map((x) => x.image)).size, 2, n);
});
