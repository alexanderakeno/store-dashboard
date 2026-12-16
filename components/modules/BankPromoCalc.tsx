"use client";

import { useMemo, useState } from "react";
import { rp } from "@/lib/format";
import { tierFor } from "@/lib/domain/bankPromo";
import type { BankPromoItem } from "@/types/bankPromo";

const digits = (s: string) => Number(s.replace(/[^\d]/g, "")) || 0;

/** Cheat sheet: type a price, see every running bank / BNPL promo that applies, biggest discount first. */
export function BankPromoCalc({ items }: { items: BankPromoItem[] }) {
  const [raw, setRaw] = useState("");
  const price = digits(raw);
  const rows = useMemo(() => {
    if (!price) return { bank: [], bnpl: [] };
    const hit = items
      .map((it) => {
        if (it.tiers.length) {
          const t = tierFor(it.tiers, price);
          return t && price >= t.min ? { it, value: t.value } : null;
        }
        return !it.minTrx || price >= it.minTrx ? { it, value: 0 } : null;
      })
      .filter((x): x is { it: BankPromoItem; value: number } => !!x);
    const sort = (a: { value: number; it: BankPromoItem }, b: { value: number; it: BankPromoItem }) => b.value - a.value || a.it.provider.localeCompare(b.it.provider);
    return { bank: hit.filter((x) => x.it.kind === "bank").sort(sort), bnpl: hit.filter((x) => x.it.kind === "bnpl").sort(sort) };
  }, [items, price]);

  return (
    <div className="space-y-3">
      <label className="block">
        <span className="sd-label">Harga barang</span>
        <input
          className="sd-input !min-h-12 !text-lg font-bold"
          inputMode="numeric"
          placeholder="Ketik harga, mis. 21499000"
          value={price ? `Rp ${price.toLocaleString("id-ID")}` : raw}
          onChange={(e) => setRaw(e.target.value)}
        />
      </label>
      {!price ? (
        <p className="text-sm text-slate-500">Ketik harga untuk melihat potongan bank dan cicilan BNPL yang bisa dipakai, diurutkan dari potongan terbesar.</p>
      ) : !rows.bank.length && !rows.bnpl.length ? (
        <p className="text-sm text-slate-500">Belum ada promo yang masuk untuk harga ini.</p>
      ) : (
        <>
          {rows.bank.length > 0 && (
            <table className="w-full text-sm">
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                {rows.bank.map(({ it, value }) => (
                  <tr key={it.id}>
                    <td className="py-2 pr-2">
                      <b className="text-slate-950">{it.provider}</b>
                      <span className="block text-xs text-slate-500">{it.name} · {it.tenor}</span>
                    </td>
                    <td className="py-2 pr-2 text-right font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">{value ? rp(value) : it.name}</td>
                    <td className="py-2 text-right">{it.codes.map((c) => <code key={c} className="inline-block rounded-md bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-900">{c}</code>)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {rows.bnpl.length > 0 && (
            <details className="rounded-xl bg-slate-50 p-3 dark:bg-slate-900">
              <summary className="cursor-pointer text-sm font-bold">Cicilan BNPL yang bisa dipakai ({rows.bnpl.length})</summary>
              <ul className="mt-2 space-y-1.5 text-sm">
                {rows.bnpl.map(({ it, value }) => (
                  <li key={it.id}>
                    <b>{it.provider}</b> · {it.name}{value ? <b className="text-emerald-700"> {rp(value)}</b> : null}
                    <span className="text-xs text-slate-500"> {it.tenor}{it.products ? ` · ${it.products}` : ""}</span>{" "}
                    {it.codes.map((c) => <code key={c} className="mr-1 inline-block rounded-md bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-900">{c}</code>)}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </div>
  );
}
