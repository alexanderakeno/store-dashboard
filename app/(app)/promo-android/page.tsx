import Link from "next/link";
import { PageIntro, Panel } from "@/components/kit";
import { APPLE_BRAND, PromoBrandBoard, PromoComingSoon } from "@/components/modules/PromoBrandBoard";
import { appConfig } from "@/config/app";
import { todayIn } from "@/lib/domain/period";
import { promoState } from "@/lib/domain/samsungPromo";
import { timeAgo } from "@/lib/format";
import { loadPage, type SearchParams } from "@/lib/page";
import { getSamsungPromo } from "@/lib/samsungPromo";

export default async function PromoAndroidPage({ searchParams }: { searchParams: SearchParams }) {
  const p = await loadPage(searchParams);
  const today = todayIn(appConfig().timeZone);
  const brands = (p.state === "ok" ? p.snap.extras.promo ?? [] : []).filter((b) => !APPLE_BRAND.test(b.brand));
  const samsung = await getSamsungPromo().catch(() => null);
  const running = (samsung?.programs ?? []).filter((x) => promoState(x.ranges, today) === "aktif");
  const types = [...running.reduce((m, x) => m.set(x.type || "Lainnya", (m.get(x.type || "Lainnya") ?? 0) + 1), new Map<string, number>())];
  return (
    <div className="sd-content">
      <PageIntro title="Promo Android" desc="Promo per brand Android yang berjalan hari ini. Promo yang lewat tanggal otomatis hilang." />
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        <Link href="/promo-samsung" className="sd-panel block p-5 transition hover:-translate-y-0.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-lg font-extrabold text-slate-950">Samsung</p>
              <p className="text-sm text-slate-500">{samsung ? `${running.length} program berjalan · diimport ${timeAgo(Date.parse(samsung.updatedAt))}` : "Belum ada data promo"}</p>
            </div>
            <span className="text-sm font-semibold text-blue-600">Buka →</span>
          </div>
          {types.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1">{types.map(([t, n]) => <span key={t} className="sd-chip !whitespace-normal">{t} <b>{n}</b></span>)}</div>
          )}
        </Link>
        <Panel>
          <p className="text-sm text-slate-500">Brand Android lain (Oppo, Xiaomi, vivo, Infinix, Huawei, dll) menyusul setelah file promonya dikirim.</p>
        </Panel>
      </div>
      {brands.length ? <PromoBrandBoard brands={brands} /> : !samsung ? <PromoComingSoon what="promo Android" /> : null}
    </div>
  );
}
