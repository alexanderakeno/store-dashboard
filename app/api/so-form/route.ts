import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { BadRequest, handle } from "@/lib/http";
import { appConfig } from "@/config/app";
import { todayIn } from "@/lib/domain/period";
import { accRows } from "@/lib/domain/accPrice";
import { brandKey, soFileName, soPick } from "@/lib/domain/soForm";
import { buildSoPdf } from "@/lib/soFormPdf";
import { getAccPriceList } from "@/lib/accPrice";
import { getSoh } from "@/lib/soh";
import { soBrandsWithPic } from "@/lib/soPic";
import { dmy } from "@/lib/format";

/** Stock opname form (PDF) for accessories: ?brand=UNIQ, ?pic=Name or all brands. Every logged-in user. */
export async function GET(req: Request) {
  return handle(async () => {
    if (!(await getSession())) return NextResponse.json({ error: "Sesi berakhir, silakan login ulang" }, { status: 401 });
    const q = new URL(req.url).searchParams;
    const brand = (q.get("brand") ?? "").trim().slice(0, 60);
    const pic = (q.get("pic") ?? "").trim().slice(0, 60);
    const cfg = appConfig();
    const today = todayIn(cfg.timeZone);
    const [soh, acc] = await Promise.all([getSoh(), getAccPriceList().catch(() => null)]);
    if (!soh) throw new BadRequest("Belum ada data SOH");
    const rows = accRows(acc?.items ?? [], soh.items);
    const { brands, cfg: picCfg } = await soBrandsWithPic(rows, today.slice(0, 7));
    const picMap = Object.fromEntries(brands.map((b) => [brandKey(b.brand), b.pic]));
    const printed = new Intl.DateTimeFormat("id-ID", { timeZone: cfg.timeZone, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date());
    const wb = soPick(rows, picMap, { brand: brand || undefined, pic: pic || undefined }, picCfg.staff);
    if (!wb.brands.length) throw new BadRequest(brand ? `Brand ${brand} tidak ada stok aksesoris` : pic ? `Belum ada brand dengan PIC ${pic}` : "Tidak ada stok aksesoris");
    const file = soFileName(wb.title, today);
    const pdf = await buildSoPdf(wb.brands, wb.title, { store: cfg.storeCode || "STORE", sohDate: soh.date ? dmy(soh.date) : "-", printed });
    return new NextResponse(Buffer.from(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${file}"`,
        "Cache-Control": "private, no-store",
      },
    });
  });
}
