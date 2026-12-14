import "server-only";
import { normalizeExtract } from "@/lib/domain/pettyCash";

/**
 * Reads one receipt / invoice photo with a vision model.
 * Provider from env: ANTHROPIC_API_KEY (Claude) or GEMINI_API_KEY (Gemini). Model overridable with PETTY_CASH_AI_MODEL.
 */
const env = (k: string) => (process.env[k] ?? "").trim();

export function aiProvider(): "anthropic" | "gemini" | null {
  if (env("ANTHROPIC_API_KEY")) return "anthropic";
  if (env("GEMINI_API_KEY")) return "gemini";
  return null;
}

const PROMPT = `Kamu membaca SATU foto struk / invoice / nota pesanan untuk klaim petty cash toko di Indonesia.
Balas HANYA JSON (tanpa teks lain) dengan bentuk:
{"isReceipt": true, "date": "YYYY-MM-DD", "merchant": "nama toko singkat", "items": "ringkasan barang", "total": 12345, "confident": true}

Aturan:
- isReceipt=false HANYA jika halaman tidak berisi transaksi sama sekali (kosong, syarat & ketentuan, iklan).
- Invoice / nota marketplace (Shopee, Tokopedia) bisa 2 halaman: isi apa yang ada di halaman ini saja — halaman 1 biasanya tanggal + barang (total boleh 0), halaman terakhir biasanya hanya Total Pembayaran (date boleh "").
- date = tanggal transaksi pada struk. Format Indonesia DD/MM/YYYY atau DD-MM-YYYY (hari dulu, lalu bulan); "Wed, 28-Oct-2026" = 2026-10-28. Baca TAHUN dengan teliti (struk tahun ini biasanya 2026); tahun 2 digit "26" = 2026.
- merchant: nama singkat toko/platform, mis. "Snapy", "Shopee", "Tokopedia", "Transmart", "Paperclip", "Indomaret".
- items: SESIMPEL MUNGKIN, 1–3 kata nama barang yang umum dalam bahasa Indonesia, tanpa merek, qty, ukuran, warna, gramasi dan harga. Banyak barang sejenis → satu nama kelompok ("Alat kebersihan", "ATK"). Bukan singkatan struk ("WPL KBL LEMON" = pembersih lantai, "RON 88 PET 380ML" = air mineral).
- Struk jasa print (Snapy dll.): "Print sticker", "Print foamboard A3", "Print color A3" — kertas / bahan tidak perlu ditulis.
- Kwitansi pembayaran faktur (mis. PT Indomarco Adi Prima): date = tanggal kwitansi ("Date"), merchant "Indomarco", items "Pembayaran", total = Uang Sejumlah / Jumlah.
- total = jumlah yang benar-benar dibayar (Grand Total / Total Pembayaran / Total Tagihan, termasuk ongkir, biaya layanan dan potongan voucher). Angka bulat Rupiah tanpa titik/koma. "47,152" atau "47.152" = 47152.
- confident=false jika tanggal atau total tidak terbaca jelas.
Contoh hasil yang benar (items + merchant): "Sticky notes" (Paperclip) · "Lakban" (Shopee) · "Tas spunbond" (Shopee) · "Air mineral" (Transmart) · "Alat kebersihan" (Transmart) · "Print sticker" (Snapy) · "Penggaris besi" (Paperclip) · "Pembayaran" (Indomarco)`;

/** Several pages in one request (fewer calls: the free AI tiers allow only a few requests a minute). */
const batchPrompt = (n: number) => `${PROMPT.replace("Kamu membaca SATU foto", `Kamu membaca ${n} foto (berurutan, masing-masing SATU halaman)`).replace("Balas HANYA JSON (tanpa teks lain) dengan bentuk:", `Balas HANYA JSON array berisi tepat ${n} objek, urut sesuai foto, tiap objek berbentuk:`)}`;

export interface Extracted {
  isReceipt: boolean;
  date: string;
  description: string;
  account: ReturnType<typeof normalizeExtract>["account"];
  amount: number;
  uncertain: boolean;
}

function parseJson(text: string): unknown {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("AI tidak mengembalikan data");
  return JSON.parse(m[0]);
}

/** Fallback order when the model list cannot be read (newest first). */
export const GEMINI_MODELS = ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash", "gemini-3-flash", "gemini-2.5-flash"];
/** The model that answered last time on this server instance — tried first. */
let geminiOk = "";
let listed: { at: number; models: string[] } | null = null;
/** Models that timed out / were busy recently on this instance: tried last for 10 minutes. */
const slow = new Map<string, number>();
/** Model that answered the last call + how long it took (sent back as the x-ai header for diagnosis). */
export const lastAi = { model: "", ms: 0, tried: "" };

/**
 * Receipt reading needs no "thinking": switching it off makes Flash answer in seconds instead of 20–40 s.
 * Gemini 2.5 takes a thinking budget (0 = off), Gemini 3+ a thinking level.
 */
function thinkingOff(model: string): Record<string, unknown> | null {
  const v = version(model);
  if (v[0] >= 3) return { thinkingConfig: { thinkingLevel: "minimal" } };
  if (v[0] === 2 && v[1] >= 5) return { thinkingConfig: { thinkingBudget: 0 } };
  return null;
}

/** "gemini-3.6-flash" → [3, 6]; used to try the newest version first. */
const version = (m: string) => (m.match(/gemini-(\d+)(?:\.(\d+))?/) ?? []).slice(1, 3).map((x) => Number(x ?? 0));

/**
 * The Flash models this API key can call right now (asked from Google, cached 1 hour), newest first,
 * "lite" last. Names change every few months, so they are not hard-coded; GEMINI_MODELS is only the fallback.
 */
export async function geminiModels(): Promise<string[]> {
  if (listed && Date.now() - listed.at < 3_600_000) return listed.models;
  try {
    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { headers: { "x-goog-api-key": env("GEMINI_API_KEY") }, signal: AbortSignal.timeout(10_000) });
    const j = (await res.json()) as { models?: Array<{ name?: string; supportedGenerationMethods?: string[] }> };
    const names = (j.models ?? [])
      .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
      .map((m) => String(m.name ?? "").replace(/^models\//, ""))
      .filter((n) => /^gemini-[\d.]+-flash/.test(n) && !/image|tts|audio|live|thinking|exp/.test(n));
    const models = names.sort((a, b) => Number(/lite/.test(a)) - Number(/lite/.test(b)) || version(b)[0] - version(a)[0] || version(b)[1] - version(a)[1] || a.length - b.length).slice(0, 6);
    if (models.length) listed = { at: Date.now(), models };
  } catch {
    // listing failed: fall back to the fixed list
  }
  return listed?.models ?? GEMINI_MODELS;
}

/** A file sent to the model: base64 data with its type (image/jpeg, application/pdf, …). */
export interface AiFile {
  mime: string;
  data: string;
}

/** Ask the vision model about one or more JPEG pages; returns the raw text reply. */
async function askAi(images: string[], prompt: string): Promise<string> {
  return askAiFiles(images.map((data) => ({ mime: "image/jpeg", data })), prompt);
}

/**
 * Ask the model about files (JPEG pages, a PDF, or none = text-only prompt); returns the raw text reply.
 * `maxTokens` = reply budget (long structured replies such as a promo letter need more).
 */
export async function askAiFiles(files: AiFile[], prompt: string, opts: { maxTokens?: number; model?: string } = {}): Promise<string> {
  const images = files;
  const p = aiProvider();
  if (!p) throw new Error("Pembacaan otomatis belum aktif: isi ANTHROPIC_API_KEY atau GEMINI_API_KEY di Vercel");
  let text = "";
  if (p === "anthropic") {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": env("ANTHROPIC_API_KEY"), "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: opts.model || env("PETTY_CASH_AI_MODEL") || "claude-sonnet-5-5",
        max_tokens: opts.maxTokens ?? 300 * images.length + 200,
        messages: [{ role: "user", content: [...images.map((f) => (f.mime === "application/pdf" ? { type: "document", source: { type: "base64", media_type: f.mime, data: f.data } } : { type: "image", source: { type: "base64", media_type: f.mime, data: f.data } })), { type: "text", text: prompt }] }],
      }),
      signal: AbortSignal.timeout(55_000),
    });
    const j = (await res.json().catch(() => null)) as { content?: Array<{ type: string; text?: string }>; error?: { message?: string } } | null;
    if (!res.ok) throw new Error(`AI error ${res.status}: ${j?.error?.message ?? "gagal"}`);
    text = j?.content?.find((c) => c.type === "text")?.text ?? "";
    lastAi.model = env("PETTY_CASH_AI_MODEL") || "claude";
  } else {
    // models change and the newest one is often busy: try what this key can use, newest first; remember what answered
    const now0 = Date.now();
    const all = [...new Set([env("PETTY_CASH_AI_MODEL"), geminiOk, ...(await geminiModels())].filter(Boolean))].slice(0, 6);
    // a model that was slow / busy a moment ago goes to the back of the queue
    const models = [...all.filter((m) => (slow.get(m) ?? 0) < now0), ...all.filter((m) => (slow.get(m) ?? 0) >= now0)];
    type GeminiReply = { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>; error?: { message?: string } };
    let j: GeminiReply | null = null;
    const tried: string[] = [];
    let busy = false;
    let answered = false;
    const deadline = now0 + 52_000; // the route has 60 s
    const call = (model: string, extra: Record<string, unknown> | null, ms: number) =>
      fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": env("GEMINI_API_KEY") },
        body: JSON.stringify({
          contents: [{ parts: [...images.map((f) => ({ inline_data: { mime_type: f.mime, data: f.data } })), { text: prompt }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0, ...(opts.maxTokens ? { maxOutputTokens: opts.maxTokens } : {}), ...(extra ?? {}) },
        }),
        signal: AbortSignal.timeout(ms),
      }).catch(() => null);
    for (const model of models) {
      if (Date.now() > deadline - 6_000) break;
      // one slow model must not eat the whole minute: ~20 s per try (more for a 4-page batch)
      const budget = () => Math.max(6_000, Math.min(opts.maxTokens ? 45_000 : images.length > 1 ? 30_000 : 20_000, deadline - Date.now()));
      const t0 = Date.now();
      const extra = thinkingOff(model);
      let res = await call(model, extra, budget());
      // a model that does not accept the thinking setting: same model without it
      if (res && res.status === 400 && extra) res = await call(model, null, budget());
      j = res ? ((await res.json().catch(() => null)) as GeminiReply | null) : null;
      if (res?.ok) {
        geminiOk = model;
        answered = true;
        lastAi.model = model;
        lastAi.ms = Date.now() - t0;
        break;
      }
      const status = res?.status ?? 0;
      tried.push(`${model}: ${status === 404 ? "tidak tersedia" : status === 429 ? "kuota habis" : status === 503 || status === 500 || status === 0 ? "sibuk" : `${status}`} ${Math.round((Date.now() - t0) / 1000)}s`);
      if (status === 429 || status === 503 || status === 500 || status === 0) {
        busy = true;
        slow.set(model, Date.now() + 600_000);
      }
      // retired (404), busy (503 / 500 / timeout) or out of quota (429): the next model usually answers
      if ([0, 404, 429, 500, 503].includes(status)) continue;
      throw new Error(`AI error ${status}: ${j?.error?.message ?? "gagal"}`);
    }
    lastAi.tried = tried.join("; ");
    if (!answered) throw new Error(`${busy ? "AI sedang sibuk / kuota habis — dicoba lagi otomatis" : "Model AI tidak tersedia"} (${tried.join("; ")})`);
    const reply = j as GeminiReply | null;
    text = reply?.candidates?.[0]?.content?.parts?.map((x) => x.text ?? "").join("") ?? "";
  }
  return text;
}

export async function extractReceipt(jpegBase64: string): Promise<Extracted> {
  return normalizeExtract(parseJson(await askAi([jpegBase64], PROMPT)));
}

/** 2–4 pages in one call → one result per page (same order); throws when the reply does not match. */
export async function extractReceipts(images: string[]): Promise<Extracted[]> {
  if (images.length === 1) return [await extractReceipt(images[0])];
  const text = await askAi(images, batchPrompt(images.length));
  const m = text.match(/\[[\s\S]*\]/);
  if (!m) throw new Error("AI tidak mengembalikan daftar");
  const arr = JSON.parse(m[0]) as unknown[];
  if (!Array.isArray(arr) || arr.length !== images.length) throw new Error(`AI membaca ${Array.isArray(arr) ? arr.length : 0} dari ${images.length} halaman`);
  return arr.map((x) => normalizeExtract(x));
}
