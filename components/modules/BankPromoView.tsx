import { dateShort, rp } from "@/lib/format";
import { itemState, rangeEnd, rangeStart } from "@/lib/domain/bankPromo";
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
