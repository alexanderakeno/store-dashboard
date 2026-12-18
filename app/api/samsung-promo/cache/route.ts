import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/session";
import { BadRequest, assertSameOrigin, handle, jsonBody } from "@/lib/http";
import { dataSource } from "@/lib/repositories";

export const maxDuration = 30;

const KEY = /^sd-sspptx:\d{1,9}:[0-9a-z]{1,10}$/;

/**
 * Admin: shared cache of what the AI read per promo picture (tab APP_AiCache).
 * { get: [keys] } → { data: { key: result } } for the keys already read on any device;
 * { put: { key: result } } stores new results. Unchanged slides of a new deck are never read again.
 */
export async function POST(req: Request) {
  return handle(async () => {
    assertSameOrigin(req);
    await requireAdmin();
    const b = await jsonBody<{ get?: unknown; put?: unknown }>(req);
    if (Array.isArray(b.get)) {
      const keys = b.get.map(String).filter((k) => KEY.test(k)).slice(0, 300);
      return NextResponse.json({ data: keys.length ? await dataSource().getAiCache(keys) : {} }, { headers: { "Cache-Control": "no-store" } });
    }
    if (b.put && typeof b.put === "object" && !Array.isArray(b.put)) {
      const entries = Object.fromEntries(Object.entries(b.put as Record<string, unknown>).filter(([k, v]) => KEY.test(k) && v && typeof v === "object").slice(0, 100));
      await dataSource().putAiCache(entries);
      return NextResponse.json({ ok: true, saved: Object.keys(entries).length });
    }
    throw new BadRequest("get / put wajib");
  });
}
