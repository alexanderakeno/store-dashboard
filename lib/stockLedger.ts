import "server-only";
import { cached, shared } from "@/lib/cache";
import { dataSource } from "@/lib/repositories";
import { appConfig } from "@/config/app";
import { todayIn } from "@/lib/domain/period";
import { buildLedger, type SoldLine } from "@/lib/domain/stockLedger";
import { getMonths, getMonthSnapshot } from "@/lib/services/dashboard";
import { getSoh } from "@/lib/soh";
import type { LedgerRow, SohHistory } from "@/types/stockLedger";

/** Snapshots kept: ~4 months of daily SOH imports. */
export const SOH_HISTORY_KEEP = 120;

/** The SOH history changes only on an SOH import (which expires the "soh" tag). */
export async function getSohHistory(): Promise<SohHistory> {
  const { value } = await cached("soh:history", 60_000, () => shared(["soh", "history"], ["soh"], 60, () => dataSource().getSohHistory()));
  return value;
}

export interface Ledger {
  rows: LedgerRow[];
  /** SOH import dates used. */
  snapshots: string[];
  names: SohHistory["names"];
  today: string;
  /** First date with data (first sales day of the dashboard, or the first SOH). */
  start: string;
}

/**
 * The Stock Ledger: SOH history (the current SOH counts as a snapshot too, so the ledger starts the
 * day this feature went live) + Merchandise Report sales of the months it covers.
 */
export async function getLedger(): Promise<Ledger> {
  const today = todayIn(appConfig().timeZone);
  const [hist, soh] = await Promise.all([getSohHistory(), getSoh().catch(() => null)]);
  const snapshots = [...hist.snapshots];
  const names = { ...hist.names };
  if (soh) {
    const d = soh.date ?? today;
    if (!snapshots.some((s) => s.date === d)) {
      const qty: Record<string, number> = {};
      for (const x of soh.items) qty[x.article] = (qty[x.article] ?? 0) + x.qty;
      snapshots.push({ date: d, qty });
    }
    for (const x of soh.items) names[x.article] ??= { category: x.category, description: x.description };
  }
  snapshots.sort((a, b) => a.date.localeCompare(b.date));
  if (!snapshots.length) return { rows: [], snapshots: [], names, today, start: today };
  // every month the dashboard has data for (the ledger reaches back to the first one)
  const registered = (await getMonths().catch(() => [])).map((m) => m.month).sort();
  const months = registered.filter((m) => m <= today.slice(0, 7));
  const sold: SoldLine[] = [];
  for (const m of months) {
    const snap = await getMonthSnapshot(m).catch(() => null);
    for (const l of snap?.merch ?? []) sold.push({ date: l.date, article: l.article, description: l.description, qty: l.qty, brand: l.brand });
  }
  const rows = buildLedger({ snapshots, names }, sold, today);
  const start = sold.reduce((a, l) => (l.date < a ? l.date : a), snapshots[0].date);
  return { rows, snapshots: snapshots.map((s) => s.date), names, today, start };
}
