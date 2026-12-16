import type { ISODate } from "@/types/domain";
import type { BankPromoItem, BankPromoLetter, BankTier } from "@/types/bankPromo";
import type { PromoRange } from "@/types/samsungPromo";
import { promoState, type PromoState } from "./samsungPromo";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const str = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const money = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[^\d]/g, ""));
  return Number.isFinite(n) && n >= 0 && n < 1e11 ? Math.round(n) : null;
};
const arr = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);

export function cleanRanges(v: unknown): PromoRange[] {
  return arr(v, 20)
    .map((r) => ({ from: str((r as Record<string, unknown>)?.from, 10), to: str((r as Record<string, unknown>)?.to, 10) }))
    .filter((r) => ISO.test(r.from) && ISO.test(r.to) && r.from <= r.to);
}

function cleanTiers(v: unknown): BankTier[] {
  return arr(v, 20)
    .map((t) => {
      const o = t as Record<string, unknown>;
      return { min: money(o?.min) ?? 0, max: money(o?.max), value: money(o?.value) ?? 0 };
    })
    .filter((t) => t.value > 0)
    .sort((a, b) => a.min - b.min);
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

/** Validate / trim a letter coming from the AI or the browser (never trust its shape). */
export function cleanLetter(raw: unknown, source: string): Omit<BankPromoLetter, "updatedAt" | "updatedBy"> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const title = str(b.title, 200) || source.replace(/\.[a-z0-9]+$/i, "");
  const letterRanges = cleanRanges(b.ranges);
  const items: BankPromoItem[] = arr(b.items, 200).map((x, i) => {
    const o = (x ?? {}) as Record<string, unknown>;
    const provider = str(o.provider, 60);
    const name = str(o.name, 120);
    const ranges = cleanRanges(o.ranges);
    return {
      id: `${i + 1}-${slug(`${provider} ${name}`)}`,
      kind: (o.kind === "bnpl" ? "bnpl" : "bank") as BankPromoItem["kind"],
      provider,
      name,
      scheme: str(o.scheme, 300),
      tenor: str(o.tenor, 80),
      tiers: cleanTiers(o.tiers),
      minTrx: money(o.minTrx),
      products: str(o.products, 160),
      codes: [...new Set(arr(o.codes, 12).map((c) => str(c, 40).toUpperCase()).filter((c) => c && c !== "-"))],
      ranges: ranges.length ? ranges : letterRanges,
      notes: arr(o.notes, 8).map((n) => str(n, 200)).filter(Boolean),
    };
  }).filter((it) => it.provider && (it.tiers.length || it.name));
  return {
    id: str(b.id, 80) || slug(title) || `letter-${Date.now()}`,
    title,
    source: str(source, 200),
    ranges: letterRanges.length ? letterRanges : [...new Map(items.flatMap((it) => it.ranges).map((r) => [`${r.from}|${r.to}`, r])).values()],
    terms: arr(b.terms, 40).map((t) => str(t, 500)).filter(Boolean),
    items,
  };
}

/** End of the range running today (or the next one); null when none. */
export function rangeEnd(ranges: PromoRange[], today: ISODate): ISODate | null {
  const r = ranges.find((x) => x.from <= today && today <= x.to) ?? ranges.filter((x) => x.from > today).sort((a, b) => a.from.localeCompare(b.from))[0];
  return r?.to ?? null;
}
export const rangeStart = (ranges: PromoRange[], today: ISODate) => ranges.filter((r) => r.from > today).map((r) => r.from).sort()[0] ?? null;

export const itemState = (it: Pick<BankPromoItem, "ranges">, today: ISODate): PromoState => promoState(it.ranges, today);

/** "Rp1,5jt" / "Rp300rb" — short money for the cheat sheet. */
export function short(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toLocaleString("id-ID", { maximumFractionDigits: 2 })}jt`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}rb`;
  return String(n);
}

/** "Disc s/d 1,5jt · min 3jt" — one line summary of an item. */
export function itemHeadline(it: BankPromoItem): string {
  const parts: string[] = [];
  if (it.tiers.length) {
    const top = Math.max(...it.tiers.map((t) => t.value));
    parts.push(`${it.tiers.length > 1 ? "s/d " : ""}Rp${short(top)}`);
    parts.push(`min ${short(Math.min(...it.tiers.map((t) => t.min)))}`);
  } else if (it.minTrx) parts.push(`min ${short(it.minTrx)}`);
  if (it.tenor) parts.push(it.tenor);
  return parts.join(" · ");
}

/** Discount for a transaction amount (highest tier the amount reaches), 0 when below the first tier. */
export function tierFor(tiers: BankTier[], amount: number): BankTier | null {
  return [...tiers].reverse().find((t) => amount >= t.min && (t.max == null || amount <= t.max)) ?? [...tiers].reverse().find((t) => amount >= t.min) ?? null;
}
