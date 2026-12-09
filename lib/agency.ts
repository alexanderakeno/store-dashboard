import "server-only";
import crypto from "node:crypto";
import { appConfig } from "@/config/app";
import { invalidate } from "@/lib/cache";
import { todayIn } from "@/lib/domain/period";
import { geminiModels } from "@/lib/pettyCash";
import { dataSource } from "@/lib/repositories";
import { WA_FREE_PER_MONTH, contentPrompt, templateDrafts, toContent, toFaq, type ContentItem, type ContentStatus, type FaqItem, type Platform } from "@/lib/domain/agency";

/**
 * Markas AI agency, mode Rp0 (owner only). Drafts and FAQ live in the master sheet's APP_Records
 * (kinds agency-*, never served by /api/records). Content uses Gemini's free quota when GEMINI_API_KEY
 * is set and falls back to templates; the chatbot never calls an AI.
 */
const env = (k: string) => (process.env[k] ?? "").trim();
const FAQ_DATE = "1970-01-01";
const uid = () => crypto.randomBytes(6).toString("hex");
const today = () => todayIn(appConfig().timeZone);
const storeLabel = () => appConfig().storeName || appConfig().appName;

export async function listContent(days = 45): Promise<ContentItem[]> {
  const t = today();
  const months = new Set([t.slice(0, 7)]);
  const d = new Date(`${t}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  months.add(d.toISOString().slice(0, 7));
  const rows = (await Promise.all([...months].map((m) => dataSource().listRecords("agency-content", m)))).flat();
  return rows
    .map((r) => toContent({ ...r.data, id: r.key, date: r.date }, { id: r.key, date: r.date }))
    .filter((x): x is ContentItem => !!x)
    .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
}

async function saveDay(date: string, items: ContentItem[], by: string) {
  await dataSource().saveRecords(
    "agency-content",
    date,
    items.map(({ id, date: _d, ...data }) => ({ key: id, data: { ...data } })),
    by,
  );
  invalidate("records:");
}

/** New drafts for one topic, one per platform: free Gemini when configured, else templates. */
export async function draftContent(topic: string, platforms: Platform[], extra: string, by: string): Promise<{ items: ContentItem[]; ai: boolean; warning?: string }> {
  const date = today();
  let items: ContentItem[] = [];
  let warning: string | undefined;
  if (env("GEMINI_API_KEY")) {
    try {
      items = await geminiDrafts(topic, platforms, extra, date);
    } catch (e) {
      warning = `AI gratis tidak menjawab (${(e as Error).message}); draf dibuat dari template.`;
    }
  }
  const ai = items.length > 0;
  if (!ai) items = templateDrafts(topic, platforms, storeLabel(), date, () => uid());
  const sameDay = (await listContent(0)).filter((x) => x.date === date);
  await saveDay(date, [...sameDay, ...items], by);
  return { items, ai, warning };
}

async function geminiDrafts(topic: string, platforms: Platform[], extra: string, date: string): Promise<ContentItem[]> {
  const prompt = contentPrompt(topic, platforms, storeLabel(), extra);
  const models = [...new Set([env("AGENCY_AI_MODEL"), ...(await geminiModels())].filter(Boolean))].slice(0, 4);
  let last = "tidak ada model";
  for (const model of models) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": env("GEMINI_API_KEY") },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json", temperature: 0.8 } }),
      signal: AbortSignal.timeout(25_000),
    }).catch(() => null);
    if (!res?.ok) {
      last = `${model}: ${res?.status ?? "timeout"}`;
      continue;
    }
    const j = (await res.json().catch(() => null)) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> } | null;
    const text = j?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    let parsed: { items?: Array<Record<string, unknown>> } = {};
    try {
      parsed = JSON.parse(text.replace(/^```(json)?|```$/g, "").trim());
    } catch {
      last = `${model}: jawaban bukan JSON`;
      continue;
    }
    const out = (parsed.items ?? [])
      .map((o) => toContent({ ...o, topic, status: "draf", by: "gemini" }, { id: uid(), date }))
      .filter((x): x is ContentItem => !!x && platforms.includes(x.platform));
    if (out.length) return out.map((x) => ({ ...x, id: uid(), date }));
    last = `${model}: draf kosong`;
  }
  throw new Error(last);
}

/** Approve, reject, edit or mark posted one draft (owner). */
export async function updateContent(id: string, date: string, patch: { status?: ContentStatus; caption?: string; script?: string; hashtags?: string; note?: string }, by: string): Promise<ContentItem> {
  const day = (await dataSource().listRecords("agency-content", date))
    .map((r) => toContent({ ...r.data, id: r.key, date: r.date }, { id: r.key, date: r.date }))
    .filter((x): x is ContentItem => !!x);
  const i = day.findIndex((x) => x.id === id);
  if (i < 0) throw new Error("Draf tidak ditemukan");
  const next = toContent({ ...day[i], ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) }, { id, date });
  if (!next) throw new Error("Caption tidak boleh kosong");
  day[i] = next;
  await saveDay(date, day, by);
  return next;
}

export async function deleteContent(id: string, date: string, by: string): Promise<void> {
  const day = (await dataSource().listRecords("agency-content", date))
    .map((r) => toContent({ ...r.data, id: r.key, date: r.date }, { id: r.key, date: r.date }))
    .filter((x): x is ContentItem => !!x && x.id !== id);
  await saveDay(date, day, by);
}

export async function listFaq(): Promise<FaqItem[]> {
  return (await dataSource().listRecords("agency-faq", FAQ_DATE)).map((r) => toFaq({ ...r.data, id: r.key }, r.key)).filter((x): x is FaqItem => !!x);
}

export async function saveFaq(items: Array<Record<string, unknown>>, by: string): Promise<FaqItem[]> {
  const clean = items.slice(0, 80).map((o) => toFaq(o, uid())).filter((x): x is FaqItem => !!x);
  await dataSource().saveRecords("agency-faq", FAQ_DATE, clean.map(({ id, ...data }) => ({ key: id, data: { ...data } })), by);
  invalidate("records:");
  return clean;
}

/** WhatsApp replies sent this month by the bot (mode Rp0 stops at the free allowance). */
export async function waUsage(): Promise<{ month: string; sent: number; limit: number }> {
  const month = today().slice(0, 7);
  const rec = (await dataSource().listRecords("agency-wa", `${month}-01`)).find((r) => r.key === "sent");
  return { month, sent: Number(rec?.data.n ?? 0) || 0, limit: Number(env("WA_MONTHLY_LIMIT")) || WA_FREE_PER_MONTH };
}

export async function countWaReply(): Promise<void> {
  const u = await waUsage();
  await dataSource().saveRecords("agency-wa", `${u.month}-01`, [{ key: "sent", data: { n: u.sent + 1 } }], "bot");
}

/** What the WhatsApp side needs to run; nothing is sent until all of it is set in Vercel. */
export function waConfig() {
  return { token: env("WA_TOKEN"), phoneId: env("WA_PHONE_ID"), verifyToken: env("WA_VERIFY_TOKEN"), appSecret: env("WA_APP_SECRET"), owner: env("WA_OWNER_NUMBER") };
}
export const waReady = () => {
  const c = waConfig();
  return !!(c.token && c.phoneId && c.verifyToken && c.appSecret);
};

export async function summary() {
  const [content, faq, wa] = await Promise.all([listContent(30).catch(() => []), listFaq().catch(() => []), waUsage().catch(() => null)]);
  const count = (s: ContentStatus) => content.filter((x) => x.status === s).length;
  return { pending: count("draf"), approved: count("disetujui"), posted: count("diposting"), rejected: count("ditolak"), faq: faq.filter((f) => f.active).length, wa, waReady: waReady(), ai: !!env("GEMINI_API_KEY") };
}
