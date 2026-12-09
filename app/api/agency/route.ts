import { NextResponse } from "next/server";
import { appConfig } from "@/config/app";
import { requireOwner } from "@/lib/auth/session";
import { BadRequest, assertSameOrigin, handle, jsonBody } from "@/lib/http";
import { deleteContent, draftContent, listContent, listFaq, saveFaq, summary, updateContent } from "@/lib/agency";
import { botReply, isPlatform, isStatus, type Platform } from "@/lib/domain/agency";

export const maxDuration = 60;
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : undefined);

/** Owner only: Markas AI agency (mode Rp0) — drafts waiting for approval, FAQ, WhatsApp usage. */
export async function GET() {
  return handle(async () => {
    await requireOwner();
    const [content, faq, sum] = await Promise.all([listContent(), listFaq(), summary()]);
    return NextResponse.json({ content, faq, summary: sum }, { headers: { "Cache-Control": "private, no-store" } });
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    assertSameOrigin(req);
    const s = await requireOwner();
    const b = await jsonBody<Record<string, unknown>>(req);
    switch (b.action) {
      case "draft": {
        const topic = str(b.topic, 160)?.trim() ?? "";
        if (!topic) throw new BadRequest("Isi topik konten dulu");
        const platforms = (Array.isArray(b.platforms) ? b.platforms : []).filter(isPlatform) as Platform[];
        if (!platforms.length) throw new BadRequest("Pilih minimal satu platform");
        return NextResponse.json(await draftContent(topic, [...new Set(platforms)], str(b.extra, 300) ?? "", s.nik));
      }
      case "update": {
        if (!isDate(b.date) || typeof b.id !== "string") throw new BadRequest("Draf tidak valid");
        const p = (b.patch ?? {}) as Record<string, unknown>;
        if (p.status !== undefined && !isStatus(p.status)) throw new BadRequest("Status tidak valid");
        const item = await updateContent(b.id, b.date, { status: p.status as never, caption: str(p.caption, 2200), script: str(p.script, 2000), hashtags: str(p.hashtags, 300), note: str(p.note, 400) }, s.nik);
        return NextResponse.json({ item });
      }
      case "delete": {
        if (!isDate(b.date) || typeof b.id !== "string") throw new BadRequest("Draf tidak valid");
        await deleteContent(b.id, b.date, s.nik);
        return NextResponse.json({ ok: true });
      }
      case "faq": {
        if (!Array.isArray(b.items)) throw new BadRequest("FAQ tidak valid");
        return NextResponse.json({ faq: await saveFaq(b.items as Array<Record<string, unknown>>, s.nik) });
      }
      case "test": {
        const msg = str(b.message, 1000) ?? "";
        if (!msg.trim()) throw new BadRequest("Tulis pesan pelanggan untuk dicoba");
        const cfg = appConfig();
        return NextResponse.json(botReply(msg, await listFaq(), cfg.storeName || cfg.appName));
      }
      default:
        throw new BadRequest("Aksi tidak dikenal");
    }
  });
}
