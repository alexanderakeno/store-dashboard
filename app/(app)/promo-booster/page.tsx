import Link from "next/link";
import { PageIntro, Panel } from "@/components/kit";
import { PeriodBadge } from "@/components/modules/BankPromoView";
import { PromoBrandBoard, PromoComingSoon, filterItems } from "@/components/modules/PromoBrandBoard";
import { appConfig } from "@/config/app";
import { todayIn } from "@/lib/domain/period";
import { promoState } from "@/lib/domain/samsungPromo";
import { rp } from "@/lib/format";
import { loadPage, type SearchParams } from "@/lib/page";
import { getSamsungPromo } from "@/lib/samsungPromo";

const BOOSTER = /booster/i;

export default async function PromoBoosterPage({ searchParams }: { searchParams: SearchParams }) {
  const p = await loadPage(searchParams);
  const today = todayIn(appConfig().timeZone);
  const samsung = await getSamsungPromo().catch(() => null);
  const boost = (samsung?.programs ?? []).filter((x) => BOOSTER.test(`${x.type} ${x.name}`) && promoState(x.ranges, today) !== "selesai");
  const rekap = filterItems(p.state === "ok" ? p.snap.extras.promo ?? [] : [], BOOSTER);
  return (
    <div className="sd-content">
      <PageIntro title="Promo Booster" desc="Tambahan (booster) di atas promo dasar: PWP booster, trade in booster, additional cashback. Hilang otomatis saat periodenya habis." />
      {boost.length > 0 && (
        <Panel title="Samsung" desc={`${boost.length} booster`} right={<Link href="/promo-samsung" className="text-sm font-semibold text-blue-600">Promo Samsung →</Link>}>
          <ul className="divide-y divide-slate-200 dark:divide-slate-700">
            {boost.map((x) => (
              <li key={x.no} className="py-2.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <b className="text-slate-950">{x.name}</b>
                  {x.value ? <span className="font-extrabold text-emerald-700 dark:text-emerald-400">{rp(x.value)}</span> : null}
                  <span className="ml-auto"><PeriodBadge it={x} today={today} /></span>
                </div>
                <p className="text-xs text-slate-500">{x.type}{x.mechanism ? ` · ${x.mechanism}` : ""}</p>
                {x.codes.length > 0 && <div className="mt-1">{x.codes.map((c) => <code key={c} className="mr-1 inline-block rounded-md bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-900">{c}</code>)}</div>}
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {rekap.length > 0 && <PromoBrandBoard brands={rekap} />}
      {!boost.length && !rekap.length && <PromoComingSoon what="promo booster" />}
    </div>
  );
}
