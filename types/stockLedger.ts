import type { ISODate } from "@/types/domain";

/** Movement columns of the Stock Ledger, in print order. */
export const LEDGER_COLS = ["masuk", "sales", "keluar"] as const;
export type LedgerCol = (typeof LEDGER_COLS)[number];

/**
 * One article · one day of the Stock Ledger, built from the SOH imports and the Merchandise Report:
 * `sales` = units sold that day (negative; a customer return is positive), `masuk` / `keluar` =
 * the stock change between two SOH imports that the sales do not explain (goods received / transfer
 * to another store or return to supplier).
 */
export interface LedgerRow {
  date: ISODate;
  article: string;
  name: string;
  open: number;
  mv: Record<LedgerCol, number>;
  close: number;
  /** Before the first SOH: stock counted back from it with the sales only (receipts / transfers unknown). */
  est?: boolean;
}

/** Every SOH import kept per date (stock per article) + the last known category / description of each article. */
export interface SohHistory {
  snapshots: Array<{ date: ISODate; qty: Record<string, number> }>;
  names: Record<string, { category: string; description: string }>;
}
