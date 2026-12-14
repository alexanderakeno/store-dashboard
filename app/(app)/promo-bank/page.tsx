import { EmptyBlock, PageIntro, Panel } from "@/components/kit";
import { requireSession } from "@/lib/auth/session";

export default async function PromoBankPage() {
  await requireSession();
  return (
    <div className="sd-content">
      <PageIntro title="Promo Bank" desc="Promo kartu kredit / cicilan / cashback bank yang berlaku di toko." />
      <Panel>
        <EmptyBlock title="Segera hadir" need={false}>Import promo bank (Excel / PDF) sedang disiapkan mengikuti format file dari principal & bank.</EmptyBlock>
      </Panel>
    </div>
  );
}
