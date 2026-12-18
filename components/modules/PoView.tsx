"use client";
import { Check, X } from "lucide-react";
import { Code } from "./PromoDetail";
import { poBenefit, poDateState } from "@/lib/domain/poPromo";
import { dateShort } from "@/lib/format";
import type { HubLetter } from "./PromoHub";
import type { PoRowView } from "@/lib/domain/poPromo";

const rp = (n: number) => `Rp${Math.round(n).toLocaleString("id-ID")}`;
const num = (n: number) => Math.round(n).toLocaleString("id-ID");
const span = (d: { from: string; to: string }) => (d.from === d.to ? dateShort(d.from) : `${dateShort(d.from)} – ${dateShort(d.to)}`);

/** PO program: its dates, a price + MAP Poin table per variant and the benefits of every purchase. */
export function PoView({ letter, today }: { letter: HubLetter; today: string }) {
  const rows = letter.po?.rows ?? [];
  const dates = letter.po?.dates ?? [];
  const hasMap = rows.some((r) => r.map);
  const benefits = letter.items.map((it) => poBenefit(it, rows));
  const total = benefits.reduce((a, b) => a + b.value, 0);
  const groups = [...rows.reduce((m, r) => m.set(r.model, [...(m.get(r.model) ?? []), r]), new Map<string, typeof rows>())];
  return (
    <div className="space-y-4">
      {dates.length > 0 && (
        <div className={`grid gap-2 ${dates.length >= 3 ? "grid-cols-3" : "grid-cols-2"}`}>
          {dates.map((d) => {
            const st = poDateState(d, today);
            return (
              <div key={d.label} className={`rounded-xl border p-2.5 ${st === "sekarang" ? "border-emerald-300 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/30" : st === "lewat" ? "border-slate-200 bg-slate-50 opacity-60 dark:border-slate-700 dark:bg-slate-900" : "border-violet-200 bg-violet-50 dark:border-violet-900 dark:bg-violet-950/30"}`}>
                <p className={`text-[10px] font-black tracking-[.1em] uppercase ${st === "sekarang" ? "text-emerald-700 dark:text-emerald-300" : "text-violet-700 dark:text-violet-300"}`}>{d.label}{st === "sekarang" ? " · berjalan" : ""}</p>
                <p className="text-[13px] leading-tight font-black text-slate-900 dark:text-slate-100">{span(d)}</p>
              </div>
            );
          })}
        </div>
      )}

      {rows.length > 0 && (
        <section>
          <p className="sd-label">Harga{hasMap ? " & MAP Poin" : ""} per varian</p>
          <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="bg-slate-900 text-left text-[10.5px] tracking-wider text-white uppercase dark:bg-slate-800">
                  <th className="px-2.5 py-2 font-bold">Varian</th>
                  <th className="px-2.5 py-2 text-right font-bold">Harga</th>
                  {hasMap && <th className="px-2.5 py-2 text-right font-bold">MAP Poin</th>}
                </tr>
              </thead>
              <tbody>
                {groups.map(([model, list]) => (
                  <FragmentRows key={model} model={model} showModel={groups.length > 1 || list.length > 1} list={list} hasMap={hasMap} />
                ))}
              </tbody>
            </table>
          </div>
          {rows.some((r) => r.listed) && <p className="mt-1 text-[11px] text-slate-500">Harga ikut Price List terbaru.</p>}
        </section>
      )}

      {benefits.length > 0 && (
        <section>
          <p className="sd-label">Benefit tiap pembelian</p>
          <div className="space-y-2">
            {benefits.map((b) => (
              <div key={b.id} className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <div className="min-w-0">
                  <p className="text-sm font-black text-slate-900 dark:text-slate-100">{b.title}</p>
                  {(b.perVariant || b.desc) && <p className="mt-0.5 text-xs text-slate-500">{b.perVariant ? "Sesuai varian (tabel di atas)" : b.desc}</p>}
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    {b.etp === true && <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-1.5 py-0.5 text-[11px] font-black text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"><Check className="size-3" />Input ETP</span>}
                    {b.etp === false && <span className="inline-flex items-center gap-1 rounded-md bg-rose-100 px-1.5 py-0.5 text-[11px] font-black text-rose-700 dark:bg-rose-950 dark:text-rose-300"><X className="size-3" />Tidak input ETP</span>}
                    {b.codes.map((c) => <Code key={c} code={c} />)}
                  </div>
                </div>
                {b.value > 0 && <p className="shrink-0 text-right text-sm font-black text-emerald-700 dark:text-emerald-400">{b.perVariant ? <span className="block text-[10px] font-bold text-slate-500">s/d</span> : null}{rp(b.value)}</p>}
              </div>
            ))}
          </div>
          {total > 0 && (
            <div className="mt-2 flex items-center justify-between rounded-xl bg-slate-900 px-3 py-2.5 text-sm text-white dark:bg-slate-800">
              <span>Total nilai benefit</span>
              <b className="text-base text-emerald-300">{benefits.some((b) => b.perVariant) ? "s/d " : ""}{rp(total)}</b>
            </div>
          )}
        </section>
      )}
      {!rows.length && !benefits.length && <p className="py-3 text-sm text-slate-500">Belum ada detail program ini.</p>}
    </div>
  );
}

function FragmentRows({ model, list, showModel, hasMap }: { model: string; list: PoRowView[]; showModel: boolean; hasMap: boolean }) {
  return (
    <>
      {showModel && (
        <tr className="bg-slate-50 dark:bg-slate-900">
          <td colSpan={hasMap ? 3 : 2} className="px-2.5 py-1.5 text-[11.5px] font-black text-slate-600 dark:text-slate-300">{model}</td>
        </tr>
      )}
      {list.map((r, i) => (
        <tr key={`${r.variant}-${i}`} className="border-t border-slate-100 align-top dark:border-slate-800">
          <td className="px-2.5 py-2">
            <span className="font-semibold text-slate-900 dark:text-slate-100">{r.variant || model}</span>
            {r.colors && <span className="block text-[11px] text-slate-400">{r.colors}</span>}
          </td>
          <td className="px-2.5 py-2 text-right whitespace-nowrap">
            <b className="text-slate-950 tabular-nums dark:text-white">{r.price ? rp(r.price) : "-"}</b>
            {r.normal && <span className="block text-[11px] text-slate-400 line-through">{rp(r.normal)}</span>}
          </td>
          {hasMap && <td className="px-2.5 py-2 text-right">{r.map ? <span className="rounded-md bg-amber-100 px-1.5 py-0.5 font-black whitespace-nowrap text-amber-800 tabular-nums dark:bg-amber-950 dark:text-amber-300">{num(r.map)}</span> : "-"}</td>}
        </tr>
      ))}
    </>
  );
}
