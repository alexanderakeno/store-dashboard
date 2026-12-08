import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/session";
import { BadRequest, assertSameOrigin, handle, jsonBody } from "@/lib/http";
import { dataSource } from "@/lib/repositories";
import { invalidate } from "@/lib/cache";
import { parseSoPic } from "@/lib/domain/soPic";
import { SO_PIC_DATE } from "@/lib/soPic";

/** Admin: save the stock opname PIC setup (PIC names + brand → PIC). */
export async function PUT(req: Request) {
  return handle(async () => {
    assertSameOrigin(req);
    const s = await requireAdmin();
    const b = await jsonBody<{ staff?: unknown; brands?: unknown }>(req);
    const cfg = parseSoPic({ staff: b.staff, brands: b.brands });
    if (!cfg.staff.length) throw new BadRequest("Isi minimal 1 nama PIC");
    await dataSource().saveRecords("so-pic", SO_PIC_DATE, [{ key: "config", data: { json: JSON.stringify(cfg) } }], s.nik);
    await dataSource().audit({ nik: s.nik, action: "so.pic", detail: `${cfg.staff.length} PIC · ${Object.keys(cfg.brands).length} brand` }).catch(() => {});
    invalidate("records:");
    return NextResponse.json({ ok: true, message: `Tersimpan: ${cfg.staff.length} PIC, ${Object.keys(cfg.brands).length} brand` });
  });
}
