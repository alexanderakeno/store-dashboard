import "server-only";
import { cached, shared } from "@/lib/cache";
import { dataSource } from "@/lib/repositories";
import type { StockLedger } from "@/types/stockLedger";

/** The ledger changes only on import (which expires the "stockledger" tag). */
const TTL_SEC = 120;

export async function getStockLedger(): Promise<StockLedger | null> {
  const { value } = await cached("stockledger:latest", TTL_SEC * 1000, () => shared(["stockledger", "latest"], ["stockledger"], TTL_SEC, () => dataSource().getStockLedger()));
  return value;
}
