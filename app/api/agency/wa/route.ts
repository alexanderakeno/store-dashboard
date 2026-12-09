import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { appConfig } from "@/config/app";
import { countWaReply, listFaq, waConfig, waReady, waUsage } from "@/lib/agency";
import { botReply } from "@/lib/domain/agency";
import { sendNotification } from "@/lib/notify";

/**
 * WhatsApp Cloud API webhook for the Markas AI chatbot (mode Rp0). Public (Meta calls it without a session),
 * so it does nothing until WA_TOKEN, WA_PHONE_ID, WA_VERIFY_TOKEN and WA_APP_SECRET are set, and every POST must
 * carry Meta's signature. Replies come from the FAQ only (no AI) and stop at the monthly free allowance;
 * a hand-over is announced to the owner through the existing notification channel.
 */
export const maxDuration = 30;

export async function GET(req: Request) {
  const u = new URL(req.url);
  const c = waConfig();
  if (waReady() && u.searchParams.get("hub.mode") === "subscribe" && u.searchParams.get("hub.verify_token") === c.verifyToken) {
    return new Response(u.searchParams.get("hub.challenge") ?? "", { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

function signedOk(raw: string, header: string | null, secret: string): boolean {
  if (!header?.startsWith("sha256=")) return false;
  const want = Buffer.from(crypto.createHmac("sha256", secret).update(raw).digest("hex"));
  const got = Buffer.from(header.slice(7));
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

type WaMessage = { from?: string; type?: string; text?: { body?: string }; id?: string };

export async function POST(req: Request) {
  if (!waReady()) return NextResponse.json({ ok: false, reason: "belum aktif" }, { status: 503 });
  const c = waConfig();
  const raw = await req.text();
  if (!signedOk(raw, req.headers.get("x-hub-signature-256"), c.appSecret)) return new Response("Bad signature", { status: 401 });
  let body: { entry?: Array<{ changes?: Array<{ value?: { messages?: WaMessage[] } }> }> } = {};
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: true });
  }
  const messages = (body.entry ?? []).flatMap((e) => (e.changes ?? []).flatMap((ch) => ch.value?.messages ?? [])).filter((m) => m.type === "text" && m.from && m.text?.body);
  if (!messages.length) return NextResponse.json({ ok: true });
  const cfg = appConfig();
  const faqs = await listFaq().catch(() => []);
  for (const m of messages.slice(0, 5)) {
    const usage = await waUsage().catch(() => null);
    const r = botReply(String(m.text?.body), faqs, cfg.storeName || cfg.appName);
    const overLimit = !usage || usage.sent >= usage.limit;
    if (!overLimit) {
      const res = await fetch(`https://graph.facebook.com/${process.env.WA_GRAPH_VERSION?.trim() || "v23.0"}/${encodeURIComponent(c.phoneId)}/messages`, {
        method: "POST",
        headers: { authorization: `Bearer ${c.token}`, "content-type": "application/json" },
        body: JSON.stringify({ messaging_product: "whatsapp", to: m.from, type: "text", text: { body: r.reply } }),
        signal: AbortSignal.timeout(10_000),
      }).catch(() => null);
      if (res?.ok) await countWaReply().catch(() => {});
    }
    if (r.handover || overLimit) {
      const who = String(m.from).replace(/\d(?=\d{4})/g, "•");
      const why = overLimit ? "batas balasan gratis bulan ini habis" : r.reason;
      await sendNotification(`<b>Markas AI: chat perlu kamu balas</b>\nPelanggan ${who} (${why}).\nPesan: ${String(m.text?.body).slice(0, 300).replace(/[<>&]/g, "")}`).catch(() => {});
    }
  }
  return NextResponse.json({ ok: true });
}
