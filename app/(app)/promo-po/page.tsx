import { PageIntro } from "@/components/kit";
import { PromoBrandBoard, PromoComingSoon, filterItems } from "@/components/modules/PromoBrandBoard";
import { loadPage, type SearchParams } from "@/lib/page";

const PO = /\bPO\b|pre[\s-]?order/i;

export default async function PromoPoPage({ searchParams }: { searchParams: SearchParams }) {
  const p = await loadPage(searchParams);
  const brands = filterItems(p.state === "ok" ? p.snap.extras.promo ?? [] : [], PO);
  return (
    <div className="sd-content">
      <PageIntro title="Promo PO" desc="Promo pre-order (PO) produk baru yang sedang dibuka." />
      {brands.length ? <PromoBrandBoard brands={brands} /> : <PromoComingSoon what="promo PO" />}
    </div>
  );
}
