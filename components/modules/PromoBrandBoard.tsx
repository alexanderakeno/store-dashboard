import Link from "next/link";
import { EmptyBlock, Panel } from "@/components/kit";
import type { PromoBrand } from "@/types/extras";

export const APPLE_BRAND = /apple|iphone|ipad|mac\b|macbook|airpods|watch/i;

/** Rekap Promo items (tab "Rekap Promo" of the monthly file), one panel per brand. */
export function PromoBrandBoard({ brands }: { brands: PromoBrand[] }) {
  if (!brands.length) return null;
  return (
    <div className="columns-1 gap-5 md:columns-2 xl:columns-3 [&>*]:mb-5 [&>*]:break-inside-avoid">
      {brands.map((b) => (
        <Panel key={b.brand} title={b.brand}>
          <ul className="divide-y divide-slate-200 dark:divide-slate-700">
            {b.items.map((i, k) => (
              <li key={k} className="py-2.5">
                <p className="text-sm font-bold text-slate-950">{i.promo}</p>
                {i.note && <p className="text-sm text-slate-500">{i.note}</p>}
              </li>
            ))}
          </ul>
        </Panel>
      ))}
    </div>
  );
}

/** Placeholder while a promo category has no material yet. */
export function PromoComingSoon({ what }: { what: string }) {
  return (
    <Panel>
      <EmptyBlock title={`Belum ada ${what} yang berjalan`} need={false}>
        Materi {what} belum dimasukkan. Kirim program letter / file promonya ke admin, nanti tampil di sini. Promo bank ada di <Link href="/promo-bank" className="font-semibold text-blue-600">Promo Bank</Link>.
      </EmptyBlock>
    </Panel>
  );
}

/** Keep only Rekap Promo items whose text matches `re` (brand panels without a match are dropped). */
export const filterItems = (brands: PromoBrand[], re: RegExp) =>
  brands.map((b) => ({ ...b, items: b.items.filter((i) => re.test(`${i.promo} ${i.note}`)) })).filter((b) => b.items.length);
