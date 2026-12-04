import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { BadRequest, handle } from "@/lib/http";
import { clampRange, linesIn } from "@/lib/domain/extra";
import { STAFF_TABLES, articleSales, staffCellLines, type StaffTable } from "@/lib/domain/drill";
import { focusKey } from "@/lib/domain/views";
import { getMonthSnapshot, resolveAsOf } from "@/lib/services/dashboard";

const keyOf = (t: StaffTable, l: Parameters<typeof focusKey>[1]) =>
  t === "grup" ? l.group : focusKey(t === "apple" ? "Apple" : t === "android" ? "Android" : "VAS", l);

/** Staff Performance cell popup: what one staff (or all staff) sold in one column / the row total. Loaded when the popup opens. */
export async function GET(req: Request) {
  return handle(async () => {
    if (!(await getSession())) return NextResponse.json({ error: "Sesi berakhir, silakan login ulang" }, { status: 401 });
    const q = new URL(req.url).searchParams;
    const month = q.get("m") ?? "";
    const table = q.get("t") as StaffTable;
    const keys = q.getAll("k").map((k) => k.slice(0, 60)).filter(Boolean).slice(0, 30);
    const staff = (q.get("s") ?? "").slice(0, 80);
    if (!/^\d{4}-\d{2}$/.test(month) || !STAFF_TABLES.includes(table) || !keys.length) throw new BadRequest("Parameter rincian tidak valid");
    const snap = await getMonthSnapshot(month);
    const asOf = resolveAsOf(snap, q.get("d"));
    const { from, to } = q.get("from") || q.get("to") ? clampRange(month, asOf, q.get("from") ?? undefined, q.get("to") ?? undefined) : { from: `${month}-01`, to: asOf };
    const lines = staffCellLines(linesIn(snap, from, to), table, keys, staff, keyOf);
    return NextResponse.json({ items: articleSales(lines, table === "vas") }, { headers: { "Cache-Control": "private, max-age=60" } });
  });
}
