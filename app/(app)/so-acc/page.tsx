import Link from "next/link";
import { EmptyBlock, PageIntro, Panel } from "@/components/kit";
import { SoPicBoard } from "@/components/modules/SoPicBoard";
import { appConfig } from "@/config/app";
import { requireSession } from "@/lib/auth/session";
import { accRows } from "@/lib/domain/accPrice";
import { soApple, soRows } from "@/lib/domain/soForm";
import { todayIn } from "@/lib/domain/period";
import { dmy } from "@/lib/format";
import { getAccPriceList } from "@/lib/accPrice";
import { getSoh } from "@/lib/soh";
import { soBrandsWithPic } from "@/lib/soPic";
import { getMonthSnapshot } from "@/lib/services/dashboard";

/** Staff names of this month's sales (suggestions for the PIC list). */
async function staffNames(month: string): Promise<string[]> {
  try {
    const snap = await getMonthSnapshot(month);
    return [...new Set(snap.lines.filter((l) => !l.isChannel && l.staffName).map((l) => l.staffName.trim()))].sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

export default async function SoAccPage() {
  const session = await requireSession();
  const code = appConfig().storeCode || "STORE";
  const today = todayIn(appConfig().timeZone);
  const [soh, acc] = await Promise.all([getSoh().catch(() => null), getAccPriceList().catch(() => null)]);
  const intro = (
    <PageIntro
      eyebrow={code}
      title="Stock Opname Aksesoris"
      desc="PIC per brand aksesoris · 1 brand = 1 PIC · dibagi rata menurut pcs & artikel · form SO PDF per PIC."
      actions={<Link href="/soh" prefetch={false} className="sd-btn">SOH</Link>}
    />
  );
  if (!soh) {
    return (
      <div className="sd-content">
        {intro}
        <Panel><EmptyBlock title="Data SOH">Belum ada SOH. Upload SOH di Data Upload → Import SOH.</EmptyBlock></Panel>
      </div>
    );
  }
  const rows = accRows(acc?.items ?? [], soh.items);
  const [{ brands, cfg }, suggestions] = await Promise.all([soBrandsWithPic(rows, today.slice(0, 7)), session.role === "admin" ? staffNames(today.slice(0, 7)) : Promise.resolve([])]);
  const apple = soApple(rows)[0];
  return (
    <div className="sd-content">
      {intro}
      {soRows(rows).length === 0 ? (
        <Panel><EmptyBlock title="Stok aksesoris">Tidak ada stok aksesoris di SOH.</EmptyBlock></Panel>
      ) : (
        <SoPicBoard brands={brands} staff={cfg.staff} sohDate={soh.date ? dmy(soh.date) : "terakhir"} isAdmin={session.role === "admin"} suggestions={suggestions} apple={apple ? { articles: apple.articles, qty: apple.qty } : null} />
      )}
    </div>
  );
}
