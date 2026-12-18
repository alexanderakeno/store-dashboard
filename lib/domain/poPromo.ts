import { matchRow, type TicketPriceItem } from "./priceTicket";
import type { BankPromoItem, PoInfo, PoRow } from "@/types/bankPromo";
import type { ISODate } from "@/types/domain";

/** A PO variant with today's price: from the price list when it has the row, else the price written in the program. */
export interface PoRowView extends PoRow {
  /** Price before the promo (struck through) when the price list has a lower promo price. */
  normal?: number;
  /** true = taken from the price list. */
  listed: boolean;
}

/** Prices of the PO rows from the price list (phones: android / apple list by brand). */
export function poRows(po: PoInfo, items: TicketPriceItem[], apple: boolean): PoRowView[] {
  return po.rows.map((r) => {
    const row = r.variant ? matchRow({ key: `${r.model} ${r.variant}`, canva: { price: r.price } }, items, apple ? "apple" : "android") : null;
    if (!row) return { ...r, listed: false };
    const sell = row.promo > 0 && row.promo < row.normal ? row.promo : row.normal;
    return { ...r, price: sell, ...(sell < row.normal ? { normal: row.normal } : {}), listed: true };
  });
}

/** A benefit of a PO program as a card: value, whether the cashier inputs it in ETP, codes. */
export interface PoBenefit {
  id: string;
  title: string;
  desc: string;
  value: number;
  /** true = input in ETP, false = not, null = the letter does not say. */
  etp: boolean | null;
  codes: string[];
  /** MAP Poin: the value depends on the variant (table). */
  perVariant: boolean;
}

const rupiahIn = (s: string) => {
  const m = s.match(/Rp\s?([\d.]+)/i);
  return m ? Number(m[1].replace(/\./g, "")) : 0;
};

export function poBenefit(it: BankPromoItem, rows: PoRow[]): PoBenefit {
  const text = [it.name, it.scheme, ...it.notes].join(" · ");
  const perVariant = /map ?poin/i.test(it.name);
  const maxMap = Math.max(0, ...rows.map((r) => r.map ?? 0));
  const etp = /tidak input etp|tanpa input etp/i.test(text) ? false : /input etp/i.test(text) || it.codes.length > 0 ? true : null;
  // the scheme keeps what is left after the value and the ETP remark
  const desc = [it.scheme, ...it.notes]
    .join(" · ")
    .replace(/senilai\s*(up to\s*)?Rp\s?[\d.]+/gi, "")
    .replace(/(tidak\s+)?input etp/gi, "")
    .replace(/\s*·\s*(·\s*)+/g, " · ")
    .replace(/^\s*·\s*|\s*·\s*$/g, "")
    .trim();
  return {
    id: it.id,
    title: it.name.replace(/\s*\/\s*[\d.]+(\s*\/\s*[\d.]+)*$/, "").replace(/\s+[\d.]{5,}$/, "").trim() || it.name,
    desc,
    value: perVariant && maxMap ? maxMap : rupiahIn(it.scheme) || rupiahIn(it.name) || rupiahIn(it.notes.join(" ")),
    etp,
    codes: it.codes,
    perVariant,
  };
}

/** Where today falls: a date before / during / after its period. */
export const poDateState = (d: { from: string; to: string }, today: ISODate): "lewat" | "sekarang" | "nanti" => (today > d.to ? "lewat" : today < d.from ? "nanti" : "sekarang");
