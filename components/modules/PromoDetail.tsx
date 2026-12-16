"use client";
import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { itemState, rangeEnd, rangeStart, short } from "@/lib/domain/bankPromo";
import { daysLeft } from "@/lib/domain/pwpPromo";
import { dateShort, rp } from "@/lib/format";
import type { ISODate } from "@/types/domain";
import type { BankPromoItem } from "@/types/bankPromo";

const rpShort = (n: number) => `Rp${short(n).replace("jt", " jt").replace("rb", " rb")}`;
const range = (min: number, max: number | null) => (max == null ? `≥ ${rpShort(min)}` : `${rpShort(min)} – ${rpShort(max + 1)}`);

/** "s/d 3 Jan · 18 hari lagi" (red when ≤ 3 days), or "Mulai 9 Des". */
function Until({ it, today }: { it: BankPromoItem; today: ISODate }) {
  if (itemState(it, today) === "akan") {
    const s = rangeStart(it.ranges, today);
    return <span className="text-xs font-semibold text-sky-700">Mulai {s ? dateShort(s) : "-"}</span>;
  }
  const end = rangeEnd(it.ranges, today);
  const left = daysLeft(end, today);
  if (!end) return null;
  return <span className={`text-xs font-semibold ${left != null && left <= 3 ? "text-rose-600" : "text-slate-500"}`}>s/d {dateShort(end)}{left != null ? ` · ${left} hari lagi` : ""}</span>;
}

/** A code the cashier types: tap to copy. */
function Code({ code }: { code: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      type="button"
      onClick={() => void navigator.clipboard?.writeText(code).then(() => { setOk(true); setTimeout(() => setOk(false), 1200); }).catch(() => {})}
      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-100 px-2.5 py-1 font-mono text-sm font-bold text-amber-900 active:scale-95"
      aria-label={`Salin kode ${code}`}
    >
      {code}{ok ? <Check className="size-3.5" /> : <Copy className="size-3.5 opacity-60" />}
    </button>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[5.5rem_1fr] gap-2 py-1.5 text-sm">
      <dt className="text-slate-500">{k}</dt>
      <dd className="min-w-0 text-slate-900 dark:text-slate-100">{children}</dd>
    </div>
  );
}

/** One promo, laid out for the cashier: what the customer gets, then how to process it. */
function PromoCard({ it, today }: { it: BankPromoItem; today: ISODate }) {
  const top = it.tiers.length ? Math.max(...it.tiers.map((t) => t.value)) : 0;
  const generic = /^semua produk/i.test(it.products);
  return (
    <article className="rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h4 className="text-base font-black text-slate-950">{it.name || it.provider}</h4>
        <Until it={it} today={today} />
      </div>
      {top > 0 && <p className="mt-0.5 text-sm text-slate-500">Potongan sampai <b className="text-emerald-700 dark:text-emerald-400">{rpShort(top)}</b></p>}

      {it.tiers.length > 1 ? (
        <table className="mt-3 w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-slate-500"><th className="pb-1 font-medium">Total belanja</th><th className="pb-1 text-right font-medium">Potongan</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {it.tiers.map((t) => (
              <tr key={`${t.min}-${t.max}`}>
                <td className="py-2 tabular-nums">{range(t.min, t.max)}</td>
                <td className="py-2 text-right text-base font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">{rpShort(t.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}

      <dl className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
        {it.tiers.length === 1 && <Row k="Belanja">{range(it.tiers[0].min, it.tiers[0].max)} → <b className="text-emerald-700">{rpShort(it.tiers[0].value)}</b></Row>}
        {!it.tiers.length && it.minTrx ? <Row k="Min. belanja">{rp(it.minTrx)}</Row> : null}
        {it.tenor && <Row k="Cicilan">{it.tenor}</Row>}
        {it.scheme && <Row k="Cara">{it.scheme}</Row>}
        {it.products && !generic && <Row k="Produk">{it.products}</Row>}
        {it.codes.length > 0 && (
          <Row k="Kode">
            <span className="flex flex-wrap gap-1.5">{it.codes.map((c) => <Code key={c} code={c} />)}</span>
          </Row>
        )}
      </dl>
      {it.notes.length > 0 && (
        <ul className="mt-2 space-y-1 rounded-xl bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-900 dark:text-slate-300">
          {it.notes.map((n) => <li key={n}>• {n}</li>)}
        </ul>
      )}
    </article>
  );
}

/** Last popup: every promo of one bank / BNPL provider in a program letter. */
export function PromoDetail({ items, today }: { items: BankPromoItem[]; today: ISODate }) {
  return <div className="space-y-3">{items.map((it) => <PromoCard key={it.id} it={it} today={today} />)}</div>;
}
