import { PageIntro } from "@/components/kit";
import { APPLE_BRAND, PromoBrandBoard, PromoComingSoon } from "@/components/modules/PromoBrandBoard";
import { loadPage, type SearchParams } from "@/lib/page";

export default async function PromoApplePage({ searchParams }: { searchParams: SearchParams }) {
  const p = await loadPage(searchParams);
  const brands = (p.state === "ok" ? p.snap.extras.promo ?? [] : []).filter((b) => APPLE_BRAND.test(b.brand));
  return (
    <div className="sd-content">
      <PageIntro title="Promo Apple" desc="Promo iPhone, iPad, Mac, Watch & AirPods yang berjalan. Promo bank & cicilan untuk Apple ada di Promo Bank." />
      {brands.length ? <PromoBrandBoard brands={brands} /> : <PromoComingSoon what="promo Apple" />}
    </div>
  );
}
