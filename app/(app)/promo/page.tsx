import Link from "next/link";
import { EmptyBlock, PageIntro, Panel } from "@/components/kit";
import { RetryButton } from "@/components/kit/RetryButton";
import { BankPromoForm, DeleteLetter, LetterExcel, MoveLetter, RestoreLetter } from "@/components/modules/BankPromoForm";
import { PromoHub, type HubLetter, type HubLink } from "@/components/modules/PromoHub";
import { appConfig } from "@/config/app";
import { isOwner, requireSession } from "@/lib/auth/session";
import { getBankPromo } from "@/lib/bankPromo";
import { itemState, letterBrand, letterCategory } from "@/lib/domain/bankPromo";
import { todayIn } from "@/lib/domain/period";
import { promoState } from "@/lib/domain/samsungPromo";
import { dateShort, timeAgo } from "@/lib/format";
import type { SearchParams } from "@/lib/page";
import { getSamsungPromo } from "@/lib/samsungPromo";
import { getPriceList } from "@/lib/pricelist";
import { poRows } from "@/lib/domain/poPromo";
import type { BankPromo, BankPromoItem, PromoCategory } from "@/types/bankPromo";

const order = (it: BankPromoItem, today: string) => (itemState(it, today) === "aktif" ? 0 : 1);
const CAT: Record<PromoCategory, string> = { bank: "Bank", android: "Android", apple: "Apple", po: "PO" };

export default async function PromoPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await requireSession();
  const q = await searchParams;
  const owner = isOwner(session); // upload & manage program letters: owner only
  const today = todayIn(appConfig().timeZone);
  let data: BankPromo;
  try {
    data = await getBankPromo();
  } catch (e) {
    return (
      <div className="sd-content">
        <PageIntro title="Promo" />
        <Panel>
          <div className="space-y-3" role="alert">
            <EmptyBlock title="Promo gagal dimuat" need={false}>Google Sheet (tab APP_BankPromo) tidak bisa dibaca saat ini: {(e as Error).message}</EmptyBlock>
            <div className="flex justify-center"><RetryButton /></div>
          </div>
        </Panel>
      </div>
    );
  }
  const [samsung, prices] = await Promise.all([getSamsungPromo().catch(() => null), data.letters.some((l) => l.po?.rows.length) ? getPriceList().catch(() => null) : null]);
  const priceItems = (prices?.items ?? []).map((x) => ({ kind: x.kind, name: x.name, normal: x.normal, promo: x.promo }));
  const running = (samsung?.programs ?? []).filter((x) => promoState(x.ranges, today) === "aktif").length;

  // expired lines are not shown; a letter with nothing left disappears
  const letters: HubLetter[] = data.letters
    .map((l) => ({
      id: l.id, title: l.title, ranges: l.ranges, terms: l.terms,
      category: letterCategory(l), brand: letterCategory(l) === "bank" ? "" : letterBrand(l),
      // PO: the table with today's prices from the price list
      ...(l.po ? { po: { dates: l.po.dates, rows: poRows(l.po, priceItems, /^apple$/i.test(letterBrand(l))) } } : {}),
      // a line disappears after its own end date, and every line disappears after the program's end date
      items: (l.ranges.length && promoState(l.ranges, today) === "selesai" ? [] : l.items.filter((it) => itemState(it.ranges.length ? it : { ranges: l.ranges }, today) !== "selesai")).sort((x, y) => order(x, today) - order(y, today)),
    }))
    .filter((l) => l.items.length);
  const links: HubLink[] = [
    ...(samsung ? [{ href: "/promo-samsung", label: "Promo Samsung", sub: `${running} program berjalan`, category: "android" as const }] : []),
    { href: "/promo-pwp", label: "Promo PWP", sub: "Paket aksesoris" },
    { href: "/promo-booster", label: "Promo Booster", sub: "Tambahan promo" },
  ];
  const c = String(q.c ?? "");
  const initial = c === "bank" || c === "android" || c === "apple" || c === "po" ? c : null;
  const shown = new Set(letters.map((l) => l.id));

  return (
    <div className="sd-content">
      <PageIntro title="Promo" desc="Klik kategori promo, pilih program, lalu klik bank / BNPL untuk detailnya. Promo yang lewat periodenya otomatis hilang." />
      <PromoHub letters={letters} links={links} today={today} initial={initial} />

      {owner && (
        <Panel title="Upload program letter" desc="Satu tempat untuk semua program letter. Excel Promo Samsung & Promo PWP tetap lewat menu Upload.">
          <BankPromoForm existing={data.letters.map((l) => ({ id: l.id, title: l.title }))} sheetUrl={appConfig().masterSheetId ? `https://docs.google.com/spreadsheets/d/${appConfig().masterSheetId}/edit` : ""} />
          {data.letters.length > 0 && (
            <ul className="mt-4 divide-y divide-slate-200 text-sm dark:divide-slate-700">
              {data.letters.map((l) => (
                <li key={l.id} className="flex flex-col gap-2 py-2 sm:flex-row sm:items-center sm:justify-between">
                  <span className="min-w-0">
                    <b>{l.title}</b>{letterBrand(l) && letterCategory(l) !== "bank" ? <span className="text-xs text-slate-500"> · {letterBrand(l)}</span> : null}
                    {!shown.has(l.id) ? <span className="text-slate-400"> (sudah berakhir)</span> : null}
                    <span className="block text-xs text-slate-500">{l.source} · {l.items.length} promo{l.ranges[0] ? ` · ${dateShort(l.ranges[0].from)} – ${dateShort(l.ranges[l.ranges.length - 1].to)}` : ""}{l.updatedAt ? ` · diimport ${timeAgo(Date.parse(l.updatedAt))}` : ""}</span>
                  </span>
                  <span className="flex shrink-0 flex-wrap items-center gap-3 sm:justify-end"><MoveLetter id={l.id} category={letterCategory(l)} brand={letterCategory(l) === "bank" ? "" : letterBrand(l)} /><LetterExcel letter={{ title: l.title, category: letterCategory(l), brand: l.brand ?? "", terms: l.terms, items: l.items }} /><DeleteLetter id={l.id} title={l.title} /></span>
                </li>
              ))}
            </ul>
          )}
          {(data.trash ?? []).length > 0 && (
            <details className="mt-4 rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-900">
              <summary className="cursor-pointer font-bold">Cadangan: promo yang dihapus / diganti ({data.trash!.length})</summary>
              <ul className="mt-2 divide-y divide-slate-200 dark:divide-slate-700">
                {data.trash!.map((l) => (
                  <li key={l.id} className="flex flex-col gap-2 py-2 sm:flex-row sm:items-center sm:justify-between">
                    <span className="min-w-0">
                      <b>{l.title}</b> <span className="sd-chip">{CAT[letterCategory(l)]}</span>
                      <span className="block text-xs text-slate-500">{l.source} · {l.items.length} promo · dihapus/diganti {timeAgo(Date.parse(String(l.deletedAt)))}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-3"><LetterExcel letter={{ title: l.title, category: letterCategory(l), brand: l.brand ?? "", terms: l.terms, items: l.items }} /><RestoreLetter id={l.id} title={l.title} /></span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <p className="mt-3 text-xs text-slate-500">Import Excel Promo Samsung / PWP: <Link href="/upload" className="font-semibold text-blue-600">menu Upload</Link>.</p>
        </Panel>
      )}
    </div>
  );
}
