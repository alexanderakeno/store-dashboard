/**
 * Markas AI agency, mode Rp0: content drafts that wait for the owner's approval, and a rule-based
 * FAQ chatbot (no AI, so customer messages never go to a free model). Pure functions only.
 */

export type Platform = "instagram" | "tiktok" | "youtube";
export const PLATFORMS: readonly Platform[] = ["instagram", "tiktok", "youtube"];
export const PLATFORM_LABEL: Record<Platform, string> = { instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube Shorts" };

export type ContentStatus = "draf" | "disetujui" | "ditolak" | "diposting";
export const STATUS_LABEL: Record<ContentStatus, string> = { draf: "Menunggu approval", disetujui: "Disetujui", ditolak: "Ditolak", diposting: "Sudah diposting" };

export interface ContentItem {
  id: string;
  /** Day it was drafted (YYYY-MM-DD, store time zone): the record's date. */
  date: string;
  platform: Platform;
  topic: string;
  /** Hook + caption (Instagram / TikTok) or title + description (YouTube). */
  caption: string;
  /** Short video script, scene by scene. */
  script: string;
  hashtags: string;
  status: ContentStatus;
  note: string;
  /** "gemini" when the free AI wrote it, "template" when it was filled without AI. */
  by: "gemini" | "template";
}

export interface FaqItem {
  id: string;
  /** Comma-separated words or phrases that trigger this answer. */
  keywords: string;
  answer: string;
  active: boolean;
}

export interface BotReply {
  reply: string;
  handover: boolean;
  reason: string;
  matched: string | null;
}

const clean = (s: unknown, max: number) => String(s ?? "").replace(/\s+\n/g, "\n").trim().slice(0, max);

export function isPlatform(v: unknown): v is Platform {
  return PLATFORMS.includes(v as Platform);
}
export function isStatus(v: unknown): v is ContentStatus {
  return v === "draf" || v === "disetujui" || v === "ditolak" || v === "diposting";
}

/** A content draft from an untyped object (a stored record or an AI answer); null when unusable. */
export function toContent(o: Record<string, unknown>, fallback: { id: string; date: string }): ContentItem | null {
  const platform = isPlatform(o.platform) ? o.platform : null;
  const caption = clean(o.caption, 2200);
  if (!platform || !caption) return null;
  return {
    id: clean(o.id, 40) || fallback.id,
    date: /^\d{4}-\d{2}-\d{2}$/.test(String(o.date ?? "")) ? String(o.date) : fallback.date,
    platform,
    topic: clean(o.topic, 160),
    caption,
    script: clean(o.script, 2000),
    hashtags: clean(o.hashtags, 300),
    status: isStatus(o.status) ? o.status : "draf",
    note: clean(o.note, 400),
    by: o.by === "gemini" ? "gemini" : "template",
  };
}

export function toFaq(o: Record<string, unknown>, id: string): FaqItem | null {
  const keywords = clean(o.keywords, 300);
  const answer = clean(o.answer, 1000);
  if (!keywords || !answer) return null;
  return { id: clean(o.id, 40) || id, keywords, answer, active: o.active !== false };
}

/** Drafts written without AI: always works, costs nothing; the owner edits before approving. */
export function templateDrafts(topic: string, platforms: Platform[], store: string, date: string, id: (p: Platform) => string): ContentItem[] {
  const t = clean(topic, 160) || "Produk pilihan minggu ini";
  const where = store ? ` di ${store}` : "";
  const tag = t.split(/[^A-Za-z0-9]+/).filter(Boolean).slice(0, 3).join("");
  const tags = `#${tag || "promo"} #gadget #promo`;
  const make = (platform: Platform, caption: string, script: string): ContentItem => ({ id: id(platform), date, platform, topic: t, caption, script, hashtags: tags, status: "draf", note: "", by: "template" });
  return platforms.map((p) =>
    p === "youtube"
      ? make(p, `${t}: yang perlu kamu tahu sebelum beli\n\nCek langsung${where}. Tanya stok dan promo terbaru lewat DM atau WhatsApp.`, `0–3 dtk: pertanyaan pembuka soal ${t}\n3–20 dtk: 3 keunggulan utama, satu per adegan\n20–30 dtk: ajak datang atau chat untuk cek stok`)
      : p === "tiktok"
        ? make(p, `POV: kamu lagi cari ${t} 👀\nCek${where}, stok dan promo bisa ditanya langsung!`, `Adegan 1: hook 2 detik dengan produk di tangan\nAdegan 2: tunjukkan 1 fitur favorit\nAdegan 3: teks ajakan "DM / chat untuk cek stok"`)
        : make(p, `${t} ✨\n\nSiap kamu bawa pulang${where}. Tanya stok, warna, dan promo terbaru lewat DM atau WhatsApp.`, `Foto 1: produk tampak depan\nFoto 2: detail fitur\nFoto 3: info promo / cara order`),
  );
}

/** Words that mean "a person should take over now" (payment, price talk, complaints, asking for staff). */
const HANDOVER = [
  ["bayar", "pembayaran"], ["transfer"], ["rekening", "no rek", "norek"], ["cicilan", "kredit", "dp"], ["nego", "kurangin", "diskon lagi", "harga pas"],
  ["komplain", "rusak", "kecewa", "refund", "retur", "garansi"], ["admin", "cs", "orang", "manusia", "staff", "telepon", "telpon"], ["ambil sekarang", "jadi beli", "mau beli", "order", "pesan"],
] as const;
const HANDOVER_REASON = ["pembayaran", "transfer", "rekening", "cicilan", "tawar harga", "komplain", "minta bicara dengan staf", "siap beli"];

const words = (s: string) => ` ${s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim()} `;

/**
 * The chatbot's answer to one customer message, from the FAQ only (no AI). Buying signals, payment,
 * complaints or a question the FAQ does not cover hand the chat to a person.
 */
export function botReply(message: string, faqs: FaqItem[], store: string): BotReply {
  const m = words(message);
  const greet = store ? `Halo, terima kasih sudah menghubungi ${store}. ` : "Halo, terima kasih sudah menghubungi kami. ";
  const hand = HANDOVER.findIndex((group) => group.some((w) => m.includes(` ${w} `)));
  if (hand >= 0) {
    return { reply: `${greet}Untuk ${HANDOVER_REASON[hand]}, staf kami akan langsung membalas chat ini sebentar lagi ya.`, handover: true, reason: HANDOVER_REASON[hand], matched: null };
  }
  let best: { faq: FaqItem; score: number } | null = null;
  for (const f of faqs) {
    if (!f.active) continue;
    const keys = f.keywords.split(",").map((k) => words(k).trim()).filter(Boolean);
    const score = keys.reduce((n, k) => n + (m.includes(` ${k} `) ? k.split(" ").length : 0), 0);
    if (score > 0 && (!best || score > best.score)) best = { faq: f, score };
  }
  if (best) return { reply: `${greet}${best.faq.answer}`, handover: false, reason: "dijawab dari FAQ", matched: best.faq.id };
  return { reply: `${greet}Pertanyaan ini akan dijawab langsung oleh staf kami sebentar lagi ya.`, handover: true, reason: "tidak ada di FAQ", matched: null };
}

/** WhatsApp service replies are free up to this many per number per month; the bot stops there (mode Rp0). */
export const WA_FREE_PER_MONTH = 1000;

/** The AI prompt for content drafts: product topic only, never customer or sales data (free tier may be read by reviewers). */
export function contentPrompt(topic: string, platforms: Platform[], store: string, extra: string): string {
  return [
    `Kamu copywriter media sosial untuk toko gadget${store ? ` "${store}"` : ""} di Indonesia.`,
    `Buat draf konten tentang: ${clean(topic, 160)}.`,
    extra ? `Catatan dari pemilik: ${clean(extra, 300)}.` : "",
    `Platform: ${platforms.map((p) => PLATFORM_LABEL[p]).join(", ")}.`,
    "Bahasa Indonesia santai, jujur, tanpa klaim harga atau stok yang tidak diberikan, tanpa menyebut merek pesaing.",
    'Jawab HANYA JSON: {"items":[{"platform":"instagram|tiktok|youtube","caption":"…","script":"naskah video per adegan, maks 6 baris","hashtags":"#a #b #c"}]} satu item per platform.',
    "Instagram: caption ≤ 600 karakter. TikTok: hook ≤ 150 karakter + 1 kalimat ajakan. YouTube Shorts: judul ≤ 90 karakter di baris pertama, lalu deskripsi singkat.",
  ]
    .filter(Boolean)
    .join("\n");
}
