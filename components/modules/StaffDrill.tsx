"use client";
import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { typeSales, type ArticleSale } from "@/lib/domain/drill";

const nf0 = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });
const num = (n: number) => nf0.format(n);
const rp = (n: number) => `${n < 0 ? "-" : ""}Rp${nf0.format(Math.abs(Math.round(n)))}`;

/** "Chelsy 2 · Flora 1" — who sold it (only shown when the popup covers several staff). */
const byStaff = (a: ArticleSale) => {
  const m = new Map<string, number>();
  for (const s of a.staff) {
    const n = (s.name.split(" ")[0] || "—").replace(/^./, (c) => c.toUpperCase());
    m.set(n, (m.get(n) ?? 0) + (s.qty || 0));
  }
  return [...m].map(([n, q]) => `${n} ${num(q)}`).join(" · ");
};

/**
 * Staff Performance popup: everything one staff (or the whole team) sold in one cell —
 * e.g. Elvina · iPad lists only the iPad types and colours. Loaded when the popup opens.
 */
export function StaffDrill({ id, who, label, value, qty, target, tg, query, multi, flat }: { id: string; who: string; label: string; value: number; qty: number; target: number; tg: number; query: string; multi: boolean; flat: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [items, setItems] = useState<ArticleSale[] | null>(null);
  const [error, setError] = useState("");
  const loading = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onToggle = async (e: Event) => {
      if ((e as Event & { newState?: string }).newState !== "open" || loading.current || items) return;
      loading.current = true;
      setError("");
      try {
        const r = await fetch(`/api/staff-detail?${query}`);
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error ?? `Gagal memuat (HTTP ${r.status})`);
        setItems(j.items ?? []);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        loading.current = false;
      }
    };
    el.addEventListener("toggle", onToggle);
    return () => el.removeEventListener("toggle", onToggle);
  }, [items, query]);

  const a = target ? (value / target) * 100 : null;
  const good = a != null && a >= tg;
  const types = items && !flat ? typeSales(items) : null;
  const Row = ({ title, sub, q, v }: { title: string; sub?: string; q: number; v: number }) => (
    <div className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] leading-snug font-bold">{title}</span>
        {sub && <span className="block text-[11px] text-slate-500">{sub}</span>}
      </span>
      <span className="shrink-0 text-right tabular-nums">
        <b className="block text-sm">{num(q)} unit</b>
        <span className="block text-[11px] text-slate-500">{rp(v)}</span>
      </span>
    </div>
  );

  return (
    <div ref={ref} id={id} popover="auto" className="m-auto max-h-[90dvh] w-[min(94vw,520px)] overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white text-left text-slate-900 shadow-2xl backdrop:bg-slate-900/30 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-5 dark:border-slate-700 dark:bg-slate-900">
        <div className="min-w-0">
          <p className="truncate text-[11px] font-black tracking-[.12em] text-blue-600 uppercase">{who}</p>
          <p className="text-base font-black">Penjualan {label}</p>
        </div>
        <button type="button" popoverTarget={id} popoverTargetAction="hide" className="sd-btn" aria-label="Tutup">✕</button>
      </div>
      <div className="grid grid-cols-[1.3fr_.7fr_1fr] gap-3 border-b border-slate-200 px-4 py-3 sm:px-5 dark:border-slate-700">
        <div><p className="text-xs text-slate-500">Sales</p><p className="text-base font-black tabular-nums">{rp(value)}</p></div>
        <div><p className="text-xs text-slate-500">Unit</p><p className="text-base font-black tabular-nums">{num(qty)}</p></div>
        <div>
          <p className="text-xs text-slate-500">Achievement</p>
          <p className={`text-base font-black tabular-nums ${a == null ? "" : good ? "text-emerald-600" : "text-rose-600"}`}>{a == null ? "—" : `${num(a)}%`}</p>
          {target > 0 && <p className="text-[11px] text-slate-500">dari {rp(target)}</p>}
        </div>
      </div>
      {!items && !error && (
        <p className="flex items-center justify-center gap-2 px-4 py-8 text-sm text-slate-500"><Loader2 className="size-4 animate-spin" /> Memuat penjualan…</p>
      )}
      {error && <p className="px-4 py-6 text-center text-sm text-rose-600" role="alert">{error}</p>}
      {types && (
        <ul className="divide-y divide-slate-200 dark:divide-slate-700">
          {types.map((t) => (
            <li key={t.type}>
              <Row title={t.type} q={t.qty} v={t.value} />
              {(multi || t.variants.length > 1 || t.variants.some((v) => v.color)) && <ul className="space-y-1 bg-slate-50/70 px-4 pt-0.5 pb-2.5 pl-7 sm:px-5 sm:pl-8 dark:bg-slate-800/30">
                {t.variants.map((v) => (
                  <li key={v.article || v.description} className="flex items-start justify-between gap-3 text-[12.5px]">
                    <span className="min-w-0 text-slate-600 dark:text-slate-300">
                      {v.color || v.description || v.article}
                      {multi && v.staff.length > 0 && <span className="block text-[11px] text-slate-400">{byStaff(v)}</span>}
                    </span>
                    <span className="shrink-0 text-slate-500 tabular-nums">{num(v.qty)} · {rp(v.value)}</span>
                  </li>
                ))}
              </ul>}
            </li>
          ))}
          {!types.length && <li className="px-4 py-6 text-center text-sm text-slate-500">Belum ada penjualan.</li>}
        </ul>
      )}
      {flat && items && (
        <ul className="divide-y divide-slate-200 dark:divide-slate-700">
          {items.map((it) => (
            <li key={it.article || it.description}>
              <Row title={it.description || it.article} sub={multi ? byStaff(it) : it.article} q={it.qty} v={it.value} />
            </li>
          ))}
          {!items.length && <li className="px-4 py-6 text-center text-sm text-slate-500">Belum ada penjualan.</li>}
        </ul>
      )}
    </div>
  );
}
