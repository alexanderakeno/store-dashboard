"use client";
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { CalendarClock, ChevronLeft, ChevronRight, CreditCard, Laptop, Package, Smartphone, X, Zap, type LucideIcon } from "lucide-react";
import { PromoDetail } from "./PromoDetail";
import { dateShort } from "@/lib/format";
import type { ISODate } from "@/types/domain";
import type { BankPromoItem, BankPromoLetter, PoDate, PromoCategory } from "@/types/bankPromo";
import type { PoRowView } from "@/lib/domain/poPromo";
import { PoView } from "./PoView";

/** A letter as the page sends it: only the lines that are still running (or about to start). */
export type HubLetter = Pick<BankPromoLetter, "id" | "title" | "ranges" | "terms"> & { category: PromoCategory; brand: string; items: BankPromoItem[]; po?: { dates: PoDate[]; rows: PoRowView[] } };
/** A bubble that opens another page (Promo Samsung, PWP, Booster, …). */
export interface HubLink { href: string; label: string; sub?: string; category?: PromoCategory }

const CAT_LABEL: Record<PromoCategory, string> = { bank: "Promo Bank", android: "Promo Android", apple: "Promo Apple", po: "Promo PO" };
const byProvider = (items: BankPromoItem[]) => [...items.reduce((m, it) => m.set(it.provider, [...(m.get(it.provider) ?? []), it]), new Map<string, BankPromoItem[]>())];
const period = (l: HubLetter) => (l.ranges.length ? `${dateShort(l.ranges[0].from)} – ${dateShort(l.ranges[l.ranges.length - 1].to)}` : "");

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

const pill = "inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-900 shadow-sm transition hover:-translate-y-0.5 hover:border-blue-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";
function Bubble({ label, sub, onClick }: { label: string; sub?: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} aria-haspopup="dialog" className={pill}>{label}{sub && <span className="text-xs font-semibold text-slate-400">{sub}</span>}</button>;
}
type Tone = { icon: LucideIcon; tint: string };
const TONE: Record<string, Tone> = {
  bank: { icon: CreditCard, tint: "bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300" },
  android: { icon: Smartphone, tint: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300" },
  apple: { icon: Laptop, tint: "bg-slate-100 text-slate-700 dark:bg-slate-700/40 dark:text-slate-200" },
  "/promo-pwp": { icon: Package, tint: "bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300" },
  "/promo-booster": { icon: Zap, tint: "bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300" },
  po: { icon: CalendarClock, tint: "bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300" },
};

/** One tile of the Promo menu: same size everywhere, icon + name + one line of detail. */
const BigBubble = ({ label, sub, tone, onClick, href }: { label: string; sub: string; tone?: Tone; onClick?: () => void; href?: string }) => {
  const Icon = tone?.icon ?? Package;
  const inner = (
    <>
      <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${tone?.tint ?? "bg-slate-100 text-slate-600"}`}><Icon className="size-5" /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm leading-tight font-black text-slate-950 sm:truncate sm:text-[15px]">{label}</span>
        <span className="mt-0.5 block text-xs leading-tight font-semibold text-slate-500 sm:truncate">{sub}</span>
      </span>
      <ChevronRight className="hidden size-5 shrink-0 text-slate-400 sm:block" />
    </>
  );
  const cls = "sd-panel flex h-full w-full flex-col items-start gap-2.5 !rounded-2xl !p-3.5 text-left sm:min-h-[76px] sm:flex-row sm:items-center sm:gap-3 transition hover:-translate-y-0.5 hover:ring-2 hover:ring-blue-500/40";
  return href ? <Link href={href} className={cls}>{inner}</Link> : <button type="button" onClick={onClick} aria-haspopup="dialog" className={cls}>{inner}</button>;
};

/**
 * One Promo menu: category bubbles (Bank / Android / Apple + links to the other promo pages)
 * → popup of program letters → popup of banks / BNPL / programs → popup with the details.
 */
export function PromoHub({ letters, links, today, initial }: { letters: HubLetter[]; links: HubLink[]; today: ISODate; initial?: PromoCategory | null }) {
  const [cat, setCat] = useState<PromoCategory | null>(initial ?? null);
  const [letterId, setLetterId] = useState<string | null>(null);
  const [provider, setProvider] = useState<string | null>(null);
  const close = () => { setCat(null); setLetterId(null); setProvider(null); };
  const inCat = (c: PromoCategory) => letters.filter((l) => l.category === c);
  const catLinks = (c: PromoCategory) => links.filter((x) => x.category === c);
  const letter = letters.find((l) => l.id === letterId) ?? null;
  const items = letter ? letter.items.filter((it) => it.provider === provider) : [];
  const count = (c: PromoCategory) => inCat(c).length + catLinks(c).length;

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {(["bank", "android", "apple", "po"] as PromoCategory[]).map((c) => (
          <BigBubble key={c} label={CAT_LABEL[c]} sub={count(c) ? `${count(c)} program berjalan` : "Belum ada promo"} tone={TONE[c]} onClick={() => setCat(c)} />
        ))}
        {links.filter((x) => !x.category).map((x) => <BigBubble key={x.href} label={x.label} sub={x.sub ?? ""} tone={TONE[x.href]} href={x.href} />)}
      </div>

      {cat && !letter && (
        <Popup title={CAT_LABEL[cat]} sub={count(cat) ? "Pilih program promo" : undefined} onClose={close}>
          {count(cat) ? (
            <div className="flex flex-col gap-2">
              {inCat(cat).map((l) => (
                <button key={l.id} type="button" onClick={() => setLetterId(l.id)} className={`${pill} justify-between !rounded-2xl text-left`}>
                  <span><span className="block">{l.title}</span><span className="block text-xs font-semibold text-slate-400">{[l.brand, period(l)].filter(Boolean).join(" · ")}</span></span>
                  <ChevronRight className="size-4 shrink-0 text-slate-400" />
                </button>
              ))}
              {catLinks(cat).map((x) => (
                <Link key={x.href} href={x.href} className={`${pill} justify-between !rounded-2xl`}>
                  <span><span className="block">{x.label}</span>{x.sub && <span className="block text-xs font-semibold text-slate-400">{x.sub}</span>}</span>
                  <ChevronRight className="size-4 shrink-0 text-slate-400" />
                </Link>
              ))}
            </div>
          ) : (
            <p className="py-4 text-center text-sm text-slate-500">Belum ada promo yang berjalan. Program letter baru akan tampil di sini setelah diupload.</p>
          )}
        </Popup>
      )}

      {letter && !provider && (() => {
        const bank = byProvider(letter.items.filter((it) => it.kind === "bank"));
        const bnpl = byProvider(letter.items.filter((it) => it.kind === "bnpl"));
        return (
          <Popup title={letter.title} sub={letter.po ? [letter.brand, "Pre-order"].filter(Boolean).join(" · ") : period(letter)} onClose={close} onBack={() => setLetterId(null)}>
            {letter.po || letter.category === "po" ? <PoView letter={letter} today={today} /> : <>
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
            {!bank.length && !bnpl.length && <p className="py-3 text-sm text-slate-500">Semua promo di program ini sudah berakhir.</p>}
            </>}
            {letter.terms.length > 0 && (
              <details className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-900">
                <summary className="cursor-pointer font-bold">Syarat &amp; Ketentuan</summary>
                <ol className="mt-2 list-decimal space-y-1 pl-5 text-slate-600">{letter.terms.map((t, i) => <li key={i}>{t}</li>)}</ol>
              </details>
            )}
          </Popup>
        );
      })()}

      {letter && provider && (
        <Popup title={provider} sub={`${letter.title} · ${items.length} promo`} onClose={close} onBack={() => setProvider(null)}>
          <PromoDetail items={items} today={today} />
        </Popup>
      )}
    </>
  );
}
