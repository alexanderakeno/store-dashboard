import type { PromoRange } from "./samsungPromo";

/** One tier of a bank promo: spend from `min` (to `max`, null = no upper limit) gets `value` Rupiah off / cashback. */
export interface BankTier {
  min: number;
  max: number | null;
  value: number;
}

/** "bank" = credit/debit card promo (BCA, Mandiri, …); "bnpl" = paylater / financing (Kredivo, HCI, …). */
export type BankPromoKind = "bank" | "bnpl";

/** One promo line of a program letter (one bank / provider and one scheme). */
export interface BankPromoItem {
  id: string;
  kind: BankPromoKind;
  /** "BCA", "Mandiri", "BRI CC & Debit", "Kredivo", … */
  provider: string;
  /** "Direct Discount", "Free Waive 1x", "True Zero", "Double Zero / Cicilan 0%", … */
  name: string;
  /** How it is given: "Potong di depan · MOP Cashback Bank", "CB by Billing maks. 5 bulan", "Bunga 0%, tanpa DP, admin 6%", … */
  scheme: string;
  /** "3, 6, 12, 18 & 24 bln", "Full Payment", … */
  tenor: string;
  /** Discount / cashback per spend tier (empty for financing promos without a discount). */
  tiers: BankTier[];
  /** Minimum transaction when there are no tiers (financing), else null. */
  minTrx: number | null;
  /** Products it applies to: "Semua produk", "Apple only", "iPhone 18 Pro & Pro Max", … */
  products: string;
  /** MOP / remarks / voucher codes to input at the cashier. */
  codes: string[];
  ranges: PromoRange[];
  /** Short extra conditions for this line ("Wajib EDC PVS", "Shark Ninja maks. 12 bln", …). */
  notes: string[];
}

/** Where a program letter is shown in the Promo menu. */
export type PromoCategory = "bank" | "apple" | "android" | "po";

/** A date of a PO program ("PO", "Pick up", "MAP Poin"). */
export interface PoDate {
  label: string;
  from: string;
  to: string;
}

/** One variant of a PO program: price (fallback when the price list has no row) and its MAP Poin. */
export interface PoRow {
  /** "Oppo Reno 17F 5G" */
  model: string;
  /** "8/128GB" */
  variant: string;
  /** "Blue · Brown" */
  colors?: string;
  price: number;
  map?: number;
}

/** Table of a PO program (shown instead of the bank / BNPL bubbles). */
export interface PoInfo {
  dates: PoDate[];
  rows: PoRow[];
}

/** One imported program letter (PDF / Excel). Several letters can run at the same time. */
export interface BankPromoLetter {
  id: string;
  title: string;
  /** Bank = general card / BNPL promo (all products); apple / android = letter for one brand / product. Old letters: absent = guessed. */
  category?: PromoCategory;
  /** Brand of an apple / android letter ("Oppo", "Samsung", "Apple"). */
  brand?: string;
  /** File name it was read from. */
  source: string;
  /** Period of the whole letter (each item has its own too). */
  ranges: PromoRange[];
  /** General terms & conditions (numbered list of the letter). */
  terms: string[];
  items: BankPromoItem[];
  /** PO program: dates and per-variant prices / MAP Poin (items = the benefits). */
  po?: PoInfo;
  updatedAt: string;
  updatedBy: string;
  /** Set when the letter was deleted or replaced by a newer upload: kept as a backup that can be restored. */
  deletedAt?: string;
  /** Row that could not be read: its original cell is written back untouched (never dropped). */
  raw?: string;
}

/** Everything stored in master tab `APP_BankPromo` (one row per letter). */
export interface BankPromo {
  letters: BankPromoLetter[];
  /** Deleted / replaced letters (newest first), restorable. Filled by `getBankPromo`. */
  trash?: BankPromoLetter[];
}
