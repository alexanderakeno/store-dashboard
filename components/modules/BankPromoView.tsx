import { dateShort, rp } from "@/lib/format";
import { itemState, rangeEnd, rangeStart, short } from "@/lib/domain/bankPromo";
import { daysLeft } from "@/lib/domain/pwpPromo";
import type { ISODate } from "@/types/domain";
import type { BankPromoItem } from "@/types/bankPromo";

const tierRange = (min: number, max: number | null) => (max == null ? `≥ ${rp(min)}` : `${rp(min)} – ${rp(max)}`);

/** Badge with the period of an item: "s/d 3 Jan 2027 · 21 hari lagi" / "Mulai 9 Des 2026". */
export function PeriodBadge({ it, today }: { it: Pick<BankPromoItem, "ranges">; today: ISODate }) {
  const state = itemState(it, today);
  if (state === "akan") {
    const s = rangeStart(it.ranges, today);
    return <span className="sd-pill shrink-0 !py-1 text-xs">Mulai {s ? dateShort(s) : "-"}</span>;
  }
  const end = rangeEnd(it.ranges, today);
  const left = daysLeft(end, today);
  const hot = left != null && left <= 3;
  return <span className={`sd-pill shrink-0 !py-1 text-xs ${hot ? "!bg-rose-100 !text-rose-700" : "!bg-emerald-100 !text-emerald-700"}`}>{end ? `s/d ${dateShort(end)} · ${left} hari lagi` : "Berjalan"}</span>;
}

/** One provider card: tiers table, tenor, scheme, codes to input. */
export function BankPromoCard({ it, today }: { it: BankPromoItem; today: ISODate }) {
  return (
    <article className="sd-panel space-y-2 p-4">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-base font-extrabold text-slate-950">{it.provider}</p>
          <p className="text-sm font-semibold text-slate-600">{it.name}</p>
        </div>
        <PeriodBadge it={it} today={today} />
      </header>
      {it.tiers.length > 0 && (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-slate-500"><th className="py-1 font-medium">Min. transaksi</th><th className="py-1 text-right font-medium">Disc / Cashback</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
            {it.tiers.map((t) => (
              <tr key={`${t.min}-${t.max}`}><td className="py-1.5 tabular-nums">{tierRange(t.min, t.max)}</td><td className="py-1.5 text-right font-bold tabular-nums text-emerald-700">{rp(t.value)}</td></tr>
            ))}
          </tbody>
        </table>
      )}
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        {!it.tiers.length && it.minTrx ? (<><dt className="text-slate-500">Min. trx</dt><dd className="font-semibold">{rp(it.minTrx)}</dd></>) : null}
        {it.tenor && (<><dt className="text-slate-500">Tenor</dt><dd>{it.tenor}</dd></>)}
        {it.scheme && (<><dt className="text-slate-500">Skema</dt><dd>{it.scheme}</dd></>)}
        {it.products && (<><dt className="text-slate-500">Produk</dt><dd>{it.products}</dd></>)}
      </dl>
      {it.codes.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {it.codes.map((c) => <code key={c} className="rounded-lg bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900">{c}</code>)}
        </div>
      )}
      {it.notes.length > 0 && <ul className="list-disc space-y-0.5 pl-5 text-xs text-slate-500">{it.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
    </article>
  );
}

const chip = (n: number) => short(n).replace(/^(\d)/, "$1");

/** Compact tier chips: "5jt–10jt 300rb". */
export function TierChips({ it }: { it: BankPromoItem }) {
  if (!it.tiers.length) return it.minTrx ? <span className="sd-chip">min {short(it.minTrx)}</span> : null;
  return (
    <>
      {it.tiers.map((t) => (
        <span key={`${t.min}-${t.max}`} className="sd-chip">
          {chip(t.min)}{t.max == null ? "+" : `–${chip(t.max + 1)}`} <b className="text-emerald-700 dark:text-emerald-400">{short(t.value)}</b>
        </span>
      ))}
    </>
  );
}

const Codes = ({ codes }: { codes: string[] }) =>
  codes.length ? <>{codes.map((c) => <code key={c} className="mr-1 inline-block rounded-md bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-900">{c}</code>)}</> : null;

/** One bank promo as a compact row (cheat sheet). */
export function BankRow({ it, today }: { it: BankPromoItem; today: ISODate }) {
  return (
    <div className="border-t border-slate-200 py-2.5 first:border-t-0 dark:border-slate-700">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <b className="text-slate-950">{it.provider}</b>
        <span className="text-xs text-slate-500">{it.name}</span>
        <span className="ml-auto"><PeriodBadge it={it} today={today} /></span>
      </div>
      <div className="my-1.5 flex flex-wrap gap-1"><TierChips it={it} /></div>
      <p className="text-xs leading-relaxed text-slate-600">
        {[it.tenor, it.scheme, it.products && it.products !== "Semua produk (Android & Apple)" ? it.products : ""].filter(Boolean).join(" · ")} <Codes codes={it.codes} />
      </p>
      {it.notes.length > 0 && <p className="mt-0.5 text-[11px] text-slate-500">{it.notes.join(" · ")}</p>}
    </div>
  );
}

/** BNPL promos of one provider, collapsible. */
export function BnplGroup({ provider, items, today, open }: { provider: string; items: BankPromoItem[]; today: ISODate; open?: boolean }) {
  return (
    <details open={open} className="border-t border-slate-200 py-2 first:border-t-0 dark:border-slate-700">
      <summary className="flex cursor-pointer list-none items-center gap-2">
        <b className="text-slate-950">{provider}</b>
        <span className="text-xs text-slate-500">{items.length} promo</span>
        <span className="ml-auto"><PeriodBadge it={items[0]} today={today} /></span>
      </summary>
      <ul className="mt-1 divide-y divide-slate-100 dark:divide-slate-800">
        {items.map((it) => (
          <li key={it.id} className="py-2 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="font-semibold text-slate-900">{it.name}</span>
              <span className="text-xs text-slate-500">{[it.tenor, it.minTrx ? `min ${short(it.minTrx)}` : ""].filter(Boolean).join(" · ")}</span>
            </div>
            <p className="text-xs text-slate-500">{it.scheme}{it.products ? ` · ${it.products}` : ""}</p>
            {it.tiers.length > 0 && <div className="mt-1 flex flex-wrap gap-1"><TierChips it={it} /></div>}
            {it.codes.length > 0 && <div className="mt-1"><Codes codes={it.codes} /></div>}
          </li>
        ))}
      </ul>
    </details>
  );
}
