import { test } from "node:test";
import assert from "node:assert/strict";
import { botReply, contentPrompt, templateDrafts, toContent, toFaq, type FaqItem } from "../lib/domain/agency";

const faqs: FaqItem[] = [
  { id: "a", keywords: "jam buka, buka jam", answer: "Buka 10.00–22.00.", active: true },
  { id: "b", keywords: "alamat, lokasi", answer: "Lantai 1 dekat lobby.", active: true },
  { id: "c", keywords: "promo", answer: "Promo lama.", active: false },
];

test("bot answers from the FAQ", () => {
  const r = botReply("Kak, jam buka toko jam berapa?", faqs, "Toko Contoh");
  assert.equal(r.handover, false);
  assert.equal(r.matched, "a");
  assert.match(r.reply, /Toko Contoh/);
  assert.match(r.reply, /10\.00/);
});

test("bot hands over on payment, buying and complaints", () => {
  for (const m of ["mau transfer ke rekening mana?", "oke kak saya mau beli yang hitam", "HP saya rusak, mau komplain", "bisa nego?"]) {
    const r = botReply(m, faqs, "");
    assert.equal(r.handover, true, m);
    assert.equal(r.matched, null);
  }
});

test("unknown questions and inactive FAQ go to a person", () => {
  assert.equal(botReply("ada promo apa?", faqs, "").handover, true);
  assert.equal(botReply("warna favorit kamu apa", faqs, "").reason, "tidak ada di FAQ");
});

test("template drafts cover every platform and stay drafts", () => {
  let n = 0;
  const d = templateDrafts("iPhone 18 Pro", ["instagram", "tiktok", "youtube"], "Toko", "2026-12-09", () => `id${n++}`);
  assert.deepEqual(d.map((x) => x.platform), ["instagram", "tiktok", "youtube"]);
  assert.ok(d.every((x) => x.status === "draf" && x.by === "template" && x.caption.includes("iPhone 18 Pro")));
});

test("records parse safely", () => {
  assert.equal(toContent({ platform: "facebook", caption: "x" }, { id: "1", date: "2026-12-09" }), null);
  assert.equal(toContent({ platform: "instagram", caption: "  " }, { id: "1", date: "2026-12-09" }), null);
  const c = toContent({ platform: "tiktok", caption: "Halo", status: "hack" }, { id: "1", date: "2026-12-09" });
  assert.equal(c?.status, "draf");
  assert.equal(toFaq({ keywords: "a", answer: "" }, "x"), null);
});

test("the AI prompt carries the topic only", () => {
  const p = contentPrompt("Galaxy S26", ["instagram"], "Toko", "");
  assert.match(p, /Galaxy S26/);
  assert.match(p, /JSON/);
});
