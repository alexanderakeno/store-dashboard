import type { ISODate } from "@/types/domain";

/** Movement columns of the Stock Ledger Report, in print order. */
export const LEDGER_COLS = ["recdDo", "recdPo", "take", "transfer", "issued", "received", "sales", "return", "purchRec", "purchRet", "locTransfer", "billCancel", "buyBack", "icc", "iccRev"] as const;
export type LedgerCol = (typeof LEDGER_COLS)[number];

/** One article · lot · date of the Stock Ledger Report. */
export interface LedgerRow {
  date: ISODate;
  article: string;
  name: string;
  lot: string;
  open: number;
  mv: Record<LedgerCol, number>;
  close: number;
}

/** Stored ledger (tab APP_StockLedger): every imported row plus the dates covered by the imports. */
export interface StockLedger {
  rows: LedgerRow[];
  /** Earliest / latest date covered by any import (the report periods). */
  from: ISODate | null;
  to: ISODate | null;
  updatedAt: string;
  updatedBy: string;
}
