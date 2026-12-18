"use client";
import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { Code } from "./PromoDetail";
import { rp } from "@/lib/format";
import { sohLetterPromo, type ShownLetter } from "@/lib/domain/sohLetterPromo";
import type { BankPromoItem } from "@/types/bankPromo";

const Head = ({ title, sub, cls }: { title: string; sub?: string; cls: string }) => (
  <div className="mb-1.5 flex items-baseline justify-between gap-2">
    <p className={`text-[11px] font-black tracking-[.12em] uppercase ${cls}`}>{title}</p>
    {sub && <p className="truncate text-[11px] font-semibold text-slate-500">{sub}</p>}
  </div>
);

/** "Permata Air Asia Card" under provider "Permata" → "Air Asia Card" (no repeated bank name). */
const nameOnly = (it: BankPromoItem) => (it.name.toLowerCase().startsWith(it.provider.toLowerCase()) ? it.name.slice(it.provider.length).trim() : it.name);

function Line({ it, value, from = "" }: { it: BankPromoItem; value: number; from?: string }) {
  return (
    <div className="flex items-start justify-between gap-3 border-t border-slate-900/5 py-2 first:border-t-0 dark:border-white/5">
      <div className="min-w-0 text-sm">
        <b>{it.provider}</b> <span className="text-xs text-slate-500">{nameOnly(it)}</span>
        {from && <span className="block text-[11px] text-slate-400">{from}</span>}
        {(it.codes.length > 0 || it.tenor) && (
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {it.codes.map((c) => <Code key={c} code={c} />)}
            {it.tenor && <span className="text-xs text-slate-500">{it.tenor}</span>}
          </div>
        )}
      </div>
      <span className="shrink-0 text-right">
        {value > 0 ? <span className="text-sm font-black text-emerald-700 dark:text-emerald-400">{rp(value)}</span> : it.minTrx ? <span className="text-xs font-semibold text-slate-500">min {rp(it.minTrx)}</span> : null}
      </span>
    </div>
  );
}

const Nett = ({ label, price }: { label: string; price: number }) => (
  <div className="mt-1 flex items-baseline justify-between gap-2 border-t border-dashed border-slate-900/20 pt-2 dark:border-white/20">
    <span className="text-xs text-slate-500">{label}</span>
    <span className="text-lg font-black text-emerald-700 dark:text-emerald-400">{rp(price)}</span>
  </div>
);

/** "Potongan Rp2.000.000" → 2000000 (brand lines often state the amount in the name). */
const amountIn = (s: string) => Number(s.match(/rp\s?([\d.]+)/i)?.[1].replace(/\./g, "") ?? 0) || 0;
const valueAt = (it: BankPromoItem, price: number) =>
  it.tiers.length ? (it.tiers.find((t) => price >= t.min && (t.max == null || price <= t.max))?.value ?? 0) : amountIn(it.name);

/** Promos of uploaded program letters for the product in the SOH price popup. */
export function SohLetterPromo({ letters, apple, brand, model, price }: { letters: ShownLetter[]; apple: boolean; brand: string; model: string; price: number }) {
  const [allBank, setAllBank] = useState(false);
  if (!letters.length || !price) return null;
  const r = sohLetterPromo(letters, { apple, brand, model }, price);
  const noCombine = r.brand.some((b) => b.letter.noCombine);
  // every bank letter in ONE list, biggest discount first (program name shown small when there are several)
  const bankRows = r.bank.flatMap(({ letter, rows }) => rows.map((x) => ({ ...x, from: letter.title }))).sort((a, b) => b.value - a.value || a.it.provider.localeCompare(b.it.provider));
  return (
    <div className="mt-3 space-y-3">
      {r.brand.map(({ letter, items }) => {
        const best = Math.max(0, ...items.map((it) => valueAt(it, price)));
        return (
          <div key={letter.id} className="rounded-2xl border border-orange-200 bg-orange-50 p-3 dark:border-orange-900/50 dark:bg-orange-950/30">
            <Head title={`${letter.category === "po" ? "PO" : "Promo"} ${letter.brand || (apple ? "Apple" : "Android")}`} sub={letter.title} cls="text-orange-800 dark:text-orange-300" />
            {items.map((it) => <Line key={it.id} it={it} value={valueAt(it, price)} />)}
            {best > 0 && <Nett label="Setelah potongan terbesar" price={price - best} />}
          </div>
        );
      })}
      {noCombine && r.bank.length > 0 && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-200">
          <b>Pilih salah satu:</b> promo brand di atas tidak bisa digabung dengan promo bank lain.
        </p>
      )}
      {bankRows.length > 0 && (
        <details className="group rounded-2xl border border-blue-200 bg-blue-50 p-3 dark:border-blue-900/50 dark:bg-blue-950/30">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2">
            <span className="min-w-0">
              <span className="block text-[11px] font-black tracking-[.12em] text-blue-800 uppercase dark:text-blue-300">{noCombine ? "Atau promo bank" : "Promo bank"} · {bankRows.length} promo</span>
              {bankRows[0].value > 0 && <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">Terbesar {bankRows[0].it.provider} {rp(bankRows[0].value)} → <b className="text-emerald-700 dark:text-emerald-400">{rp(price - bankRows[0].value)}</b></span>}
            </span>
            <ChevronDown className="size-4 shrink-0 text-blue-700 transition group-open:rotate-180" />
          </summary>
          <div className="mt-1.5">
            {(allBank ? bankRows : bankRows.slice(0, 4)).map(({ it, value, from }) => <Line key={`${from}-${it.id}`} it={it} value={value} from={r.bank.length > 1 ? from : ""} />)}
            {bankRows.length > 4 && (
              <button type="button" className="mt-1 text-xs font-bold text-blue-700 dark:text-blue-300" onClick={() => setAllBank((x) => !x)}>
                {allBank ? "Tampilkan lebih sedikit" : `Lihat semua ${bankRows.length} promo bank`}
              </button>
            )}
            {bankRows[0].value > 0 && <Nett label={`Setelah potongan terbesar (${bankRows[0].it.provider})`} price={price - bankRows[0].value} />}
          </div>
        </details>
      )}
      {r.bnpl.length > 0 && (
        <details className="group rounded-2xl border border-violet-200 bg-violet-50 p-3 dark:border-violet-900/50 dark:bg-violet-950/30">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2">
            <span className="text-[11px] font-black tracking-[.12em] text-violet-800 uppercase dark:text-violet-300">Cicilan BNPL · {r.bnpl.length} pilihan</span>
            <ChevronDown className="size-4 text-violet-700 transition group-open:rotate-180" />
          </summary>
          <div className="mt-1.5">{r.bnpl.map(({ it, value }) => <Line key={it.id} it={it} value={value} />)}</div>
        </details>
      )}
    </div>
  );
}
