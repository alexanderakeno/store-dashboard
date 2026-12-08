import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { BadRequest, handle } from "@/lib/http";
import { appConfig } from "@/config/app";
import { todayIn } from "@/lib/domain/period";
import { accRows } from "@/lib/domain/accPrice";
import { soFileName, soFormWorkbook } from "@/lib/domain/soForm";
import { buildXlsx } from "@/lib/xlsx/write";
import { getAccPriceList } from "@/lib/accPrice";
import { getSoh } from "@/lib/soh";
import { getPicAcc } from "@/lib/picAcc";
import { dmy } from "@/lib/format";

/** Stock opname form (Excel) for accessories: ?brand=UNIQ, ?pic=Name or all brands. Every logged-in user. */
export async function GET(req: Request) {
  return handle(async () => {
    if (!(await getSession())) return NextResponse.json({ error: "Sesi berakhir, silakan login ulang" }, { status: 401 });
    const q = new URL(req.url).searchParams;
    const brand = (q.get("brand") ?? "").trim().slice(0, 60);
    const pic = (q.get("pic") ?? "").trim().slice(0, 60);
    const cfg = appConfig();
    const today = todayIn(cfg.timeZone);
    const [soh, acc, picMap] = await Promise.all([getSoh(), getAccPriceList().catch(() => null), getPicAcc(today.slice(0, 7))]);
    if (!soh) throw new BadRequest("Belum ada data SOH");
    const rows = accRows(acc?.items ?? [], soh.items);
    const printed = new Intl.DateTimeFormat("id-ID", { timeZone: cfg.timeZone, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date());
    const wb = soFormWorkbook(rows, picMap, { store: cfg.storeCode || "STORE", sohDate: soh.date ? dmy(soh.date) : "-", printed }, { brand: brand || undefined, pic: pic || undefined });
    if (!wb.sheets.length) throw new BadRequest(brand ? `Brand ${brand} tidak ada stok aksesoris` : pic ? `Belum ada brand dengan PIC ${pic}` : "Tidak ada stok aksesoris");
    const file = soFileName(wb.title, today);
    return new NextResponse(Buffer.from(buildXlsx(wb.sheets)), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${file}"`,
        "Cache-Control": "private, no-store",
      },
    });
  });
}
