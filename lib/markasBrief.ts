import "server-only";
import { appConfig } from "@/config/app";
import { addDays, prevMonth, todayIn } from "@/lib/domain/period";
import { homeView } from "@/lib/domain/views";
import { lobBreakdown, perfCards, staffStats, timeGonePct } from "@/lib/domain/extra";
import { totals } from "@/lib/domain/kpi";
import { accRows } from "@/lib/domain/accPrice";
import { soApple } from "@/lib/domain/soForm";
import { picGroups } from "@/lib/domain/soPic";
import { isNonStock } from "@/lib/domain/nonStock";
import { getMonthLines, getMonthSnapshot, getMonths, resolveAsOf } from "@/lib/services/dashboard";
import { getSoh, stockKosong } from "@/lib/soh";
import { getAccPriceList } from "@/lib/accPrice";
import { getPriceHistory, getPriceList } from "@/lib/pricelist";
import { soBrandsWithPic } from "@/lib/soPic";
import { records } from "@/lib/records";
import type { RecordKind } from "@/lib/repositories/types";
import type { SalesLine } from "@/types/domain";

/**
 * Markas AI: one read-only brief of everything the dashboard knows about the store (the QF10 Google
 * Sheets behind it) — sales & target, week vs last week, staff, stock / SOH / stock kosong, SO aksesoris
 * per PIC, price changes and the admin records. The 3D agents read it; every part is optional so one
 * failing source never hides the rest.
 */
const r0 = (n: number) => Math.round(n);
const r1 = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 10) / 10);
const safe = async <T>(f: () => Promise<T>): Promise<T | null> => {
  try {
    return await f();
  } catch {
    return null;
  }
};

async function salesPart(month: string) {
  const snap = await getMonthSnapshot(month);
  const asOf = resolveAsOf(snap);
  const h = homeView(snap, asOf);
  const tg = timeGonePct(month, asOf);
  const cards = perfCards(h).map((c) => ({ key: c.key, label: c.label, actual: r0(c.actual), target: r0(c.target), pct: r1(c.achievementPct) }));
  // this week (Sunday → as-of date) vs the same days of last week
  const dow = new Date(`${asOf}T00:00:00Z`).getUTCDay();
  const wStart = addDays(asOf, -dow);
  const lwStart = addDays(wStart, -7);
  const lwEnd = addDays(asOf, -7);
  const needPrev = lwStart < `${month}-01`;
  const before: SalesLine[] = needPrev ? ((await safe(() => getMonthLines(prevMonth(month))))?.lines ?? []) : [];
  const all = [...before, ...snap.lines];
  const tw = all.filter((l) => l.date >= wStart && l.date <= asOf);
  const lw = all.filter((l) => l.date >= lwStart && l.date <= lwEnd);
  const tTw = totals(tw);
  const tLw = totals(lw);
  const bTw = lobBreakdown(tw);
  const bLw = lobBreakdown(lw);
  const lob = [
    ...Object.entries(bTw.apple).map(([k, v]) => ({ lob: k, tw: v, lw: bLw.apple[k] ?? { qty: 0, value: 0 } })),
    ...Object.entries(bTw.android).map(([k, v]) => ({ lob: k, tw: v, lw: bLw.android[k] ?? { qty: 0, value: 0 } })),
    { lob: "Aksesoris", tw: bTw.acc, lw: bLw.acc },
    { lob: "VAS", tw: bTw.vas, lw: bLw.vas },
  ]
    .filter((x) => x.tw.value || x.lw.value)
    .map((x) => ({ lob: x.lob, qty: x.tw.qty, value: r0(x.tw.value), lwQty: x.lw.qty, lwValue: r0(x.lw.value), growth: x.lw.value ? r1(((x.tw.value - x.lw.value) / x.lw.value) * 100) : null }))
    .sort((a, b) => b.value - a.value);
  const staff = staffStats(snap.lines.filter((l) => l.date <= asOf), snap.target, tg)
    .map((s) => ({ name: s.name, actual: r0(s.totals.sales), target: r0(s.target), pct: r1(s.achievementPct), upt: r1(s.totals.upt), atv: r0(s.totals.atv ?? 0) }))
    .sort((a, b) => b.actual - a.actual);
  return {
    month,
    asOf,
    timeGone: r1(tg),
    total: { actual: r0(h.achievement.actual), target: r0(h.achievement.target), pct: r1(h.achievement.achievementPct), gap: r0(h.achievement.gap), estimate: r0(h.estimate), estimatePct: r1(h.estimatePct), requiredPerDay: h.requiredPerDay == null ? null : r0(h.requiredPerDay) },
    cards,
    upt: r1(h.totals.upt),
    atv: r0(h.totals.atv ?? 0),
    invoices: h.totals.invoices,
    today: { date: h.day.date, sales: r0(h.day.totals.sales), pct: r1(h.day.achievement.achievementPct), invoices: h.day.totals.invoices },
    week: { from: wStart, to: asOf, sales: r0(tTw.sales), lwFrom: lwStart, lwTo: lwEnd, lwSales: r0(tLw.sales), growth: tLw.sales ? r1(((tTw.sales - tLw.sales) / tLw.sales) * 100) : null, lob },
    staff,
    warnings: [...snap.warnings, ...snap.extras.warnings].slice(0, 5),
  };
}

async function stockPart(month: string) {
  const soh = await getSoh();
  if (!soh) return null;
  const acc = await safe(() => getAccPriceList());
  const items = soh.items.filter((x) => !isNonStock(x));
  const byCat = new Map<string, { articles: number; qty: number }>();
  for (const x of items) {
    if (x.qty <= 0) continue;
    const c = byCat.get(x.category) ?? { articles: 0, qty: 0 };
    c.articles++;
    c.qty += x.qty;
    byCat.set(x.category, c);
  }
  const snap = await safe(() => getMonthSnapshot(month));
  const kosong = snap ? await safe(() => stockKosong(soh, snap)) : null;
  const rows = accRows(acc?.items ?? [], soh.items);
  const so = await safe(() => soBrandsWithPic(rows, month));
  const apple = soApple(rows)[0];
  return {
    sohDate: soh.date,
    importedAt: soh.updatedAt ?? null,
    categories: [...byCat].map(([category, v]) => ({ category, ...v })).sort((a, b) => b.qty - a.qty),
    kosong: kosong
      ? {
          from: kosong.from,
          to: kosong.to,
          count: kosong.groups.reduce((a, g) => a + g.items.length, 0),
          top: kosong.groups
            .flatMap((g) => g.items.map((i) => ({ category: g.category, description: i.description, sold: i.sold, alt: i.alt.slice(0, 3) })))
            .sort((a, b) => b.sold - a.sold)
            .slice(0, 12),
        }
      : null,
    soAcc: so
      ? {
          staff: so.cfg.staff,
          pics: picGroups(so.brands, so.cfg.staff).map((g) => ({ pic: g.pic, brands: g.brands.map((b) => b.brand), articles: g.articles, qty: g.qty })),
          brands: so.brands.length,
          articles: so.brands.reduce((a, b) => a + b.articles, 0),
          qty: so.brands.reduce((a, b) => a + b.qty, 0),
        }
      : null,
    apple: apple ? { articles: apple.articles, qty: apple.qty } : null,
  };
}

async function pricePart() {
  const [list, hist] = await Promise.all([safe(() => getPriceList()), safe(() => getPriceHistory(400))]);
  const latest = hist?.length ? hist.reduce((m, x) => (x.ts > m ? x.ts : m), hist[0].ts) : null;
  const changes = (hist ?? []).filter((x) => x.ts === latest);
  return {
    dates: list?.dates ?? {},
    items: list?.items.length ?? 0,
    lastImport: latest,
    changes: changes.length,
    sample: changes.slice(0, 12).map((x) => ({ name: x.name, change: x.change, old: x.oldPromo ?? x.oldNormal, new: x.newPromo ?? x.newNormal })),
  };
}

async function adminPart(month: string, today: string) {
  const kinds: RecordKind[] = ["bnpl", "feedback", "reason", "checklist-spv", "checklist-staff", "report"];
  const out: Record<string, { month: number; today: number }> = {};
  await Promise.all(
    kinds.map(async (k) => {
      const rs = await records(k, month);
      out[k] = { month: rs.length, today: rs.filter((r) => r.date === today).length };
    }),
  );
  return out;
}

export async function markasBrief() {
  const cfg = appConfig();
  const today = todayIn(cfg.timeZone);
  const months = (await safe(() => getMonths())) ?? [];
  const month = months.some((m) => m.month === today.slice(0, 7)) ? today.slice(0, 7) : (months.map((m) => m.month).sort().pop() ?? today.slice(0, 7));
  const [sales, stock, price, admin] = await Promise.all([safe(() => salesPart(month)), safe(() => stockPart(month)), safe(() => pricePart()), safe(() => adminPart(month, today))]);
  return { store: cfg.storeCode, generatedAt: new Date().toISOString(), today, month, sales, stock, price, admin };
}

export type MarkasBrief = Awaited<ReturnType<typeof markasBrief>>;
