import Link from "next/link";
import { EmptyBlock, PageIntro, Panel } from "@/components/kit";
import { RetryButton } from "@/components/kit/RetryButton";
import { PageStatus } from "@/components/layout/PageStatus";
import { SohView } from "@/components/modules/SohView";
import { StockKosong } from "@/components/modules/StockKosong";
import { appConfig } from "@/config/app";
import { monthStart, todayIn } from "@/lib/domain/period";
import { packSohRows, sohRows } from "@/lib/domain/soh";
import { skuPrices, type SkuPrices } from "@/lib/domain/skuPrice";
import { getPriceList } from "@/lib/pricelist";
import { getSamsungPromo } from "@/lib/samsungPromo";
import { etpPromos, exclusions, variantPromo } from "@/lib/domain/samsungPromo";
import { fulfillmentText } from "@/lib/domain/stockKosong";
import { dmy, timeAgo } from "@/lib/format";
import { loadPage, type SearchParams } from "@/lib/page";
import { getSoh, stockKosong } from "@/lib/soh";
import type { SohSnapshot } from "@/types/soh";
import { getAccPriceList } from "@/lib/accPrice";
import { accPriceMap, accRows } from "@/lib/domain/accPrice";
import { isNonStock, isNonStockBrand } from "@/lib/domain/nonStock";
import { soBrandsWithPic } from "@/lib/soPic";
import { soApple } from "@/lib/domain/soForm";
import { SoFormDownload } from "@/components/modules/SoFormDownload";
import { getPwpPromo } from "@/lib/pwpPromo";
import { pwpPrices, variantPwp } from "@/lib/domain/pwpPromo";
import { getBankPromo } from "@/lib/bankPromo";
import { activeLetters } from "@/lib/domain/sohLetterPromo";

/**
 * Price list per SOH article (+ Samsung PWP / trade in / EIP / ETP per variant), memoised per
 * (price list, SOH, promo, day): the inputs are the cached objects, so it is computed once per data
 * refresh instead of on every view. The result is read-only.
 */
const priceMemo = new WeakMap<object, WeakMap<object, Map<string, SkuPrices>>>();
const NO_PROMO = {};
async function sohPrices(soh: SohSnapshot, today: string): Promise<SkuPrices> {
  const list = await getPriceList().catch(() => null);
  const hasSamsung = !!list?.items.some((x) => x.kind === "android" && /samsung/i.test(x.brand));
  const promo = hasSamsung ? await getSamsungPromo().catch(() => null) : null;
  const pwp = list ? await getPwpPromo().catch(() => null) : null;
  const k1 = list ?? NO_PROMO;
  let a = priceMemo.get(k1);
  if (!a) priceMemo.set(k1, (a = new WeakMap()));
  let b = a.get(soh);
  if (!b) a.set(soh, (b = new Map()));
  const k3 = `${today}|${promo ? (promo as { updatedAt?: string }).updatedAt ?? "p" : "-"}|${pwp?.updatedAt ?? "-"}`;
  const hit = b.get(k3);
  if (hit) return hit;
  const prices = skuPrices(list, soh.items);
  if (promo) {
    const excl = exclusions(promo.programs);
    for (const m of prices.models)
      if (m.kind === "android" && /samsung/i.test(m.brand))
        for (const v of m.variants) {
          const vp = variantPromo(v.name, promo, today, appConfig().storeCode, excl, v.articles ?? []);
          const etp = etpPromos(v.name, promo.programs, today, appConfig().storeCode);
          if (vp || etp.length) v.samsung = { ...(vp ?? { items: [], cash: { total: 0, kinds: [] }, pwp: 0, info: [] }), etp };
        }
  }
  if (pwp && list) {
    const acc = await getAccPriceList().catch(() => null);
    const pp = pwpPrices(list.items, acc?.items ?? []);
    for (const m of prices.models)
      for (const v of m.variants) {
        const b = variantPwp(v.articles ?? [], pwp, today, pp);
        if (b.length) v.pwp = b;
      }
  }
  // the client only needs the prices, not the article lists
  for (const m of prices.models) for (const v of m.variants) delete v.articles;
  if (b.size > 4) b.clear();
  b.set(k3, prices);
  return prices;
}

function Tabs({ kosong, count }: { kosong: boolean; count?: number }) {
  return (
    <nav className="sd-tabs grid-cols-2" aria-label="Tampilan SOH">
      <Link href="/soh" prefetch={false} className="sd-tab" aria-current={!kosong ? "page" : undefined}>Stock</Link>
      <Link href="/soh?v=kosong" prefetch={false} className="sd-tab" aria-current={kosong ? "page" : undefined}>
        Stock Kosong{count ? <span className="ml-1.5 rounded-full bg-rose-600 px-1.5 py-0.5 text-[11px] text-white">{count}</span> : null}
      </Link>
    </nav>
  );
}

export default async function SohPage({ searchParams }: { searchParams: SearchParams }) {
  const p = await loadPage(searchParams);
  if (p.state !== "ok") return <PageStatus title="SOH" p={p} />;
  // promotor accounts: stock only — no SO forms, no links to other menus
  const promotor = p.session.role === "promotor";
  const manage = promotor ? undefined : <Link href="/upload#soh" prefetch={false} className="sd-btn">Kelola SOH</Link>;
  const intro = "SOH per kategori dari PDF Sales Dashboard V6 / Excel Stock Position Report · Qty Sold dari Sales Person.";

  let soh: SohSnapshot | null;
  try {
    soh = await getSoh();
  } catch (e) {
    // a failed read is NOT "no data" — say so and offer a retry
    return (
      <div className="sd-content">
        <PageIntro title="Stock On Hand" desc={intro} actions={manage} />
        <Panel>
          <div className="space-y-3" role="alert">
            <EmptyBlock title="SOH gagal dimuat" need={false}>Google Sheet (tab APP_SOH) tidak bisa dibaca saat ini: {(e as Error).message}</EmptyBlock>
            <div className="flex justify-center"><RetryButton /></div>
          </div>
        </Panel>
      </div>
    );
  }
  if (!soh) {
    return (
      <div className="sd-content">
        <PageIntro title="Stock On Hand" desc={intro} actions={manage} />
        <Panel><EmptyBlock title="Data SOH">Belum ada SOH. Upload PDF Stock On Hand atau Excel Stock Position Report di Data Upload → Import SOH.</EmptyBlock></Panel>
      </div>
    );
  }

  const kosong = await stockKosong(soh, p.snap);
  const kosongCount = kosong.groups.reduce((a, g) => a + g.items.length, 0);

  if (p.q.v === "kosong") {
    const { groups, from, to, partial } = kosong;
    const meta = { store: appConfig().storeCode, from, to, sohDate: soh.date };
    const text: Record<string, string> = { "": fulfillmentText(groups, meta) };
    for (const g of groups) text[g.category] = fulfillmentText([g], meta);
    const range = `${dmy(meta.from)} – ${dmy(to)}`;
    return (
      <div className="sd-content">
        <PageIntro
          title="Stock On Hand"
          desc={`Need fulfillment: device yang terjual ${range} tapi kosong di SOH ${soh.date ? dmy(soh.date) : "terakhir"}. Aksesoris tidak termasuk (AirPods termasuk).`}
          actions={manage}
        />
        <Tabs kosong count={kosongCount} />
        {partial && <div className="alert warn">Data penjualan bulan lalu tidak tersedia — yang dihitung hanya mulai {dmy(monthStart(p.month))}.</div>}
        <StockKosong groups={groups} text={text} range={range} />
      </div>
    );
  }

  // price popup per SKU (with Samsung promos): optional — a failed price-list read must not hide the stock
  const today = todayIn(appConfig().timeZone);
  const [prices, bankPromo] = await Promise.all([sohPrices(soh, today), getBankPromo().catch(() => null)]);
  // uploaded program letters (bank / brand) → promo boxes in the price popup
  const letters = bankPromo ? activeLetters(bankPromo.letters, today) : [];
  // accessories: the accessories price list per article (else the SOH unit price) — optional as well
  const acc = await getAccPriceList().catch(() => null);
  // Qoala / Koala protection and provider products (Telkomsel, Indosat, XL …) are not shelf stock: hidden
  const hidden = new Set((acc?.items ?? []).filter((x) => isNonStockBrand(x.brand)).map((x) => x.article));
  const items = soh.items.filter((x) => !hidden.has(x.article.trim().toUpperCase()) && !isNonStock(x));
  const accPrices = accPriceMap(acc?.items ?? [], items);
  // manual stock opname form per brand / PIC (PIC from tab PIC ACC of this month's file)
  const accList = promotor ? [] : accRows(acc?.items ?? [], items);
  const soList = promotor ? [] : (await soBrandsWithPic(accList, today.slice(0, 7))).brands;
  const appleSo = soApple(accList)[0];

  return (
    <div className="sd-content">
      <PageIntro
        title="Stock On Hand"
        desc={`Update stok ${soh.date ? dmy(soh.date) : "–"} · diimport ${soh.updatedAt ? timeAgo(Date.parse(soh.updatedAt)) : "–"} · Qty Sold dari Sales Person s/d ${dmy(p.asOf)}.`}
        actions={manage}
      />
      <Tabs kosong={false} count={kosongCount} />
      {!promotor && <SoFormDownload brands={soList} sohDate={soh.date ? dmy(soh.date) : "terakhir"} apple={appleSo ? { articles: appleSo.articles, qty: appleSo.qty } : null} />}
      <SohView letters={letters} priceLink={!promotor} categories={soh.categories} packed={packSohRows(sohRows(items, p.snap.lines, p.asOf), soh.categories)} prices={prices} accPrices={Object.keys(accPrices).length ? accPrices : undefined} today={today} initialCat={p.q.cat ?? ""} initialSearch={(p.q.s ?? "").trim()} initialType={p.q.j ?? ""} initialSeries={p.q.sr ?? ""} />
    </div>
  );
}
