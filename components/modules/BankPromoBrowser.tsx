"use client";
import { useEffect, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { BankRow, BnplGroup } from "./BankPromoView";
import { dateShort } from "@/lib/format";
import type { ISODate } from "@/types/domain";
import type { BankPromoItem, BankPromoLetter } from "@/types/bankPromo";

/** A letter as the page sends it: only the items that are still running (or about to start). */
export type LetterCard = Pick<BankPromoLetter, "id" | "title" | "ranges" | "terms"> & { items: BankPromoItem[] };

const byProvider = (items: BankPromoItem[]) => [...items.reduce((m, it) => m.set(it.provider, [...(m.get(it.provider) ?? []), it]), new Map<string, BankPromoItem[]>())];
const period = (l: LetterCard) => (l.ranges.length ? `${dateShort(l.ranges[0].from)} – ${dateShort(l.ranges[l.ranges.length - 1].to)}` : "");

function Popup({ title, sub, onClose, onBack, children }: { title: string; sub?: string; onClose: () => void; onBack?: () => void; children: ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && (onBack ?? onClose)();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose, onBack]);
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/50 sm:items-center sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="sd-panel flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-b-none sm:rounded-b-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
          {onBack && <button type="button" className="sd-btn ghost !p-1.5" onClick={onBack} aria-label="Kembali"><ChevronLeft className="size-5" /></button>}
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-base font-black text-slate-950">{title}</h3>
            {sub && <p className="text-xs text-slate-500">{sub}</p>}
          </div>
          <button type="button" className="sd-btn ghost !p-1.5" onClick={onClose} aria-label="Tutup"><X className="size-5" /></button>
        </div>
        <div className="overflow-y-auto px-4 py-3">{children}</div>
      </div>
    </div>
  );
}

function Bubble({ label, sub, onClick }: { label: string; sub?: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-haspopup="dialog" className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-900 shadow-sm transition hover:-translate-y-0.5 hover:border-blue-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
      {label}{sub && <span className="text-xs font-semibold text-slate-400">{sub}</span>}
    </button>
  );
}

/** Promo Bank: one bubble per program letter → popup of bank / BNPL bubbles → popup with the promo details. */
export function BankPromoBrowser({ letters, today }: { letters: LetterCard[]; today: ISODate }) {
  const [letterId, setLetterId] = useState<string | null>(null);
  const [provider, setProvider] = useState<string | null>(null);
  const letter = letters.find((l) => l.id === letterId) ?? null;
  const close = () => { setLetterId(null); setProvider(null); };
  const items = letter ? letter.items.filter((it) => it.provider === provider) : [];
  const bank = letter ? byProvider(letter.items.filter((it) => it.kind === "bank")) : [];
  const bnpl = letter ? byProvider(letter.items.filter((it) => it.kind === "bnpl")) : [];

  return (
    <>
      <div className="flex flex-wrap gap-3">
        {letters.map((l) => (
          <button key={l.id} type="button" onClick={() => setLetterId(l.id)} aria-haspopup="dialog" className="sd-panel inline-flex items-center gap-3 rounded-full !px-5 !py-3 text-left transition hover:-translate-y-0.5 hover:ring-2 hover:ring-blue-500/40">
            <span>
              <span className="block text-base font-black text-slate-950">{l.title}</span>
              <span className="block text-xs font-semibold text-slate-500">{period(l)}</span>
            </span>
            <ChevronRight className="size-5 shrink-0 text-slate-400" />
          </button>
        ))}
      </div>

      {letter && !provider && (
        <Popup title={letter.title} sub={period(letter)} onClose={close}>
          {bank.length > 0 && (
            <section className="mb-4">
              <p className="sd-label">Kartu Kredit / Debit</p>
              <div className="flex flex-wrap gap-2">{bank.map(([p]) => <Bubble key={p} label={p} onClick={() => setProvider(p)} />)}</div>
            </section>
          )}
          {bnpl.length > 0 && (
            <section className="mb-4">
              <p className="sd-label">BNPL / Paylater</p>
              <div className="flex flex-wrap gap-2">{bnpl.map(([p]) => <Bubble key={p} label={p} onClick={() => setProvider(p)} />)}</div>
            </section>
          )}
          {letter.terms.length > 0 && (
            <details className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-900">
              <summary className="cursor-pointer font-bold">Syarat &amp; Ketentuan</summary>
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-slate-600">{letter.terms.map((t, i) => <li key={i}>{t}</li>)}</ol>
            </details>
          )}
        </Popup>
      )}

      {letter && provider && (
        <Popup title={provider} sub={`${letter.title} · ${items.length} promo`} onClose={close} onBack={() => setProvider(null)}>
          {items[0]?.kind === "bnpl"
            ? <BnplGroup provider={provider} items={items} today={today} open />
            : <div>{items.map((it) => <BankRow key={it.id} it={it} today={today} />)}</div>}
        </Popup>
      )}
    </>
  );
}
