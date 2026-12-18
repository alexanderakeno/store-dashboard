import type { ISODate } from "@/types/domain";
import type { BankPromoItem, BankPromoLetter, PromoCategory } from "@/types/bankPromo";
import { itemState, letterBrand, letterCategory, tierFor } from "./bankPromo";
import { promoState } from "./samsungPromo";

/** What the SOH popup needs of a program letter (only running / upcoming lines). */
export interface ShownLetter {
  id: string;
  title: string;
  category: PromoCategory;
  brand: string;
  /** S&K says it cannot be combined with other bank promos. */
  noCombine: boolean;
  items: BankPromoItem[];
}

/**
 * Letters still running today: a line ends on its own end date, and every line ends with the program's end date.
 * Shared by the Promo menu and the SOH popup.
 */
export function activeLetters(letters: BankPromoLetter[], today: ISODate): ShownLetter[] {
  return letters
    .filter((l) => !l.deletedAt && !(l.ranges.length && promoState(l.ranges, today) === "selesai"))
    .map((l) => {
      const category = letterCategory(l);
      return {
        id: l.id,
        title: l.title,
        category,
        brand: category === "bank" ? "" : letterBrand(l),
        noCombine: l.terms.some((t) => /tidak\s+(dapat|bisa)\s+(di)?gabung.*promo\s+bank/i.test(t)),
        items: l.items.filter((it) => itemState(it.ranges.length ? it : { ranges: l.ranges }, today) !== "selesai"),
      };
    })
    .filter((l) => l.items.length);
}

/** Lower case words only, short forms spelled out ("AW" → "apple watch", "AirPod" → "airpods", "12th" → "12"). */
const norm = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\b(\d+)(st|nd|rd|th)\b/g, "$1").replace(/\b(gen|generation)\b/g, " ").replace(/\baw\b/g, "apple watch").replace(/\bairpod\b/g, "airpods").replace(/\s+/g, " ").trim();

const FAMILY = /^(iphone|ipad|imac|macbook|mac|airpods|watch|galaxy|tab|buds|fold|flip|pad|reno|find|redmi|poco|mate|pura|nova)$/;

const APPLE_WORD = /\b(apple|iphone|ipad|mac|macbook|imac|airpods|watch)\b/;
const NOISE = /\b(series|only|all|user|digiplus|digimap|produk|product|products|termasuk|untuk|seluruh)\b/g;

/**
 * Does the "Produk" text of a promo line apply to this product?
 * "Semua produk" → all; "Apple only" / "Produk Apple" → Apple; "Android only" → Android; "Apple & Android" → all;
 * otherwise model names ("Oppo Find X10 Series", "iPhone 15, 16, 17, 18, Duo", "iPhone 18 Pro & Pro Max").
 */
export function productOk(products: string, p: { apple: boolean; brand: string; model: string }): boolean {
  const t = products.toLowerCase().replace(/\(.*?\)/g, " ").replace(/\s+/g, " ").trim();
  if (!t || /semua|all products?\b|seluruh produk/.test(t)) return true;
  if (/android only|hanya android/.test(t)) return !p.apple;
  if (/apple only|hanya apple|^produk apple/.test(t)) return p.apple;
  if (/apple/.test(t) && /android/.test(t)) return true;
  if (/\bandroid\b/.test(t) && !APPLE_WORD.test(t)) return !p.apple;
  const hay = ` ${norm(`${p.brand} ${p.model}`)} `;
  const phrases = t.split(/,|&|\/|\bdan\b|\+/).map((s) => norm(s.replace(NOISE, " "))).filter(Boolean);
  // "S12" = "Series 12" = "12"; "AW" = "Apple Watch"
  const has = (w: string) => hay.includes(` ${w} `) || (/^s\d+$/.test(w) && hay.includes(` ${w.slice(1)} `)) || (/^\d+$/.test(w) && hay.includes(` s${w} `));
  if (!phrases.length) return true;
  const lead = phrases[0].split(" ")[0];
  const hit = phrases.some((ph, i) => {
    const words = ph.split(" ").filter(Boolean);
    const full = i > 0 && words[0] !== lead ? [lead, ...words] : words; // "16" after "iphone 15" = "iphone 16"
    // a phrase that names its own product family ("AirPods 5" after "Apple Watch S12") stands on its own
    return full.every(has) || (i > 0 && FAMILY.test(words[0]) && words.every(has));
  });
  if (hit) return true;
  // only a brand / product family named ("Oppo", "iPhone") → that family
  return false;
}

export interface SohLetterPromo {
  /** Brand letters (Android / Apple) that name this product. */
  brand: Array<{ letter: ShownLetter; items: BankPromoItem[] }>;
  /** General bank card promos for this price, biggest discount first. */
  bank: Array<{ letter: ShownLetter; rows: Array<{ it: BankPromoItem; value: number }> }>;
  /** BNPL lines whose minimum transaction this price reaches. */
  bnpl: Array<{ it: BankPromoItem; value: number; letter: string }>;
}

/** Promos of the uploaded program letters for one product at one price (SOH popup). */
export function sohLetterPromo(letters: ShownLetter[], p: { apple: boolean; brand: string; model: string }, price: number): SohLetterPromo {
  const out: SohLetterPromo = { brand: [], bank: [], bnpl: [] };
  const sameBrand = (l: ShownLetter) =>
    l.category === "apple" || (l.category === "po" && /^apple$/i.test(l.brand)) ? p.apple : !p.apple && (!l.brand || `${p.brand} ${p.model}`.toLowerCase().includes(l.brand.toLowerCase()));
  for (const l of letters) {
    if (l.category !== "bank") {
      if (!sameBrand(l)) continue;
      const items = l.items.filter((it) => productOk(it.products, p));
      if (items.length) out.brand.push({ letter: l, items });
      continue;
    }
    const rows: Array<{ it: BankPromoItem; value: number }> = [];
    for (const it of l.items) {
      if (!productOk(it.products, p)) continue;
      let value = 0;
      if (it.tiers.length) {
        const t = tierFor(it.tiers, price);
        if (!t || price < t.min) continue;
        value = t.value;
      } else if (it.minTrx && price < it.minTrx) continue;
      if (it.kind === "bnpl") out.bnpl.push({ it, value, letter: l.title });
      else rows.push({ it, value });
    }
    rows.sort((a, b) => b.value - a.value || a.it.provider.localeCompare(b.it.provider));
    if (rows.length) out.bank.push({ letter: l, rows });
  }
  return out;
}
