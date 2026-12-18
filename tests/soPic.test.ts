import { test } from "node:test";
import assert from "node:assert/strict";
import { addNewBrands, balanceBrands, parseSoPic, picGroups, resolvePics } from "../lib/domain/soPic";
import type { SoBrand } from "../lib/domain/soForm";

const B = (brand: string, articles: number, qty: number, pic = ""): SoBrand => ({ brand, articles, qty, pic });
const raw = "UNIQ:227:477;Samsung:59:243;MACHINO:70:234;MUTUALL:41:131;Lainnya:19:119;MONOCOZZI:49:88;MICROPACK:29:87;Ibacks:13:75;CASESTUDI:47:70;KORA:11:63;PANZERGLASS:14:47;Xiaomi:19:47;Huawei:12:45;ZAGG:16:45;Nilkin:12:39;NODX:14:39;ESR:8:29;Kaizen:4:27;KRATOS:13:26;PHILIPS:13:26;LUMENIQ:5:24;VENTION:12:20;ANKER:12:19;CARE:7:18;Infinix:9:18;AUKEY:9:15;Microsoft:2:15;QCY:10:15;Baseus:10:14;Oppo:6:14;Raptic:8:13;VERBATIM:4:12;FLAUNT:5:11;JBL:11:11;Ugreen:3:7;DEFUNC:3:6;LEVEL UP:2:6;PIONEER:3:6;STM:4:6;First Champion:4:5;A.ELEMENTS:3:4;Cygnett:2:4;ELAGO:2:3;MOPHIE:1:2;OTTERBOX:2:2;ILUV:1:1";
const brands = raw.split(";").map((x) => x.split(":")).map(([b, a, q]) => B(b, +a, +q));
const staff = ["P1", "P2", "P3", "P4", "P5", "P6", "P7"];

test("SO PIC: every brand gets exactly one PIC, loads are even (except one huge brand)", () => {
  const m = balanceBrands(brands, staff);
  assert.equal(Object.keys(m).length, brands.length);
  const g = picGroups(brands.map((b) => ({ ...b, pic: m[b.brand.toUpperCase()] })), staff);
  const big = g.find((x) => x.brands.some((b) => b.brand === "UNIQ"))!;
  assert.deepEqual(big.brands.map((b) => b.brand), ["UNIQ"]);
  const rest = g.filter((x) => x !== big).map((x) => x.qty);
  assert.ok(Math.max(...rest) - Math.min(...rest) < 90, `spread ${rest}`);
});

test("SO PIC: saved choices stay, new brands / removed PIC go to the lightest PIC", () => {
  const cfg = { staff: ["A", "B"], brands: { UNIQ: "A", SAMSUNG: "A", MACHINO: "Z" } };
  const m = resolvePics(brands.slice(0, 5), cfg);
  assert.equal(m.UNIQ, "A");
  assert.equal(m.SAMSUNG, "A");
  assert.equal(m.MACHINO, "B"); // Z is no PIC anymore → lightest
  assert.deepEqual(resolvePics(brands.slice(0, 2), { staff: [], brands: {} }, { UNIQ: "Sheet" }), { UNIQ: "Sheet" });
});

test("SO PIC: stored JSON is cleaned (unknown PIC dropped, names trimmed, duplicates removed)", () => {
  assert.deepEqual(parseSoPic('{"staff":[" Adi  Rizki ","Adi Rizki","Imam"],"brands":{"uniq":"Adi Rizki","kora":"Nobody"}}'), { staff: ["Adi Rizki", "Imam"], brands: { UNIQ: "Adi Rizki" } });
  assert.deepEqual(parseSoPic("not json"), { staff: [], brands: {} });
});

test("brand baru masuk ke PIC dengan qty paling sedikit, brand lama tidak pindah", () => {
  const b = (brand: string, qty: number, articles = 1) => ({ brand, pic: "", qty, articles });
  const brands = [b("UNIQ", 100), b("ANKER", 30), b("NEWA", 5), b("NEWB", 20)];
  const cfg = { staff: ["Adi", "Imam"], brands: { UNIQ: "Adi", ANKER: "Imam" } };
  const r = resolvePics(brands, cfg);
  assert.equal(r.UNIQ, "Adi");
  assert.equal(r.ANKER, "Imam");
  // smallest new brand first: NEWA (5) → Imam (30), then NEWB (20) → Imam (35 < 100)
  assert.equal(r.NEWA, "Imam");
  assert.equal(r.NEWB, "Imam");
  assert.deepEqual(addNewBrands(brands, cfg.staff, cfg.brands), { NEWA: "Imam", NEWB: "Imam" });
});
