import "server-only";
import { appConfig } from "@/config/app";
import type { BusinessRules } from "@/config/business";
import { monthEnd, prevMonth, todayIn, addDays } from "@/lib/domain/period";
import { parseControlSheet } from "@/lib/parsers/controlSheet";
import { parseTargetStore } from "@/lib/parsers/targetStore";
import type { MonthKey, TrafficEntry } from "@/types/domain";
import type { AppRecord, AppUser, AuditEntry, DataSource, HistoryInput, HistorySummary, MonthEntry, MonthRaw, RawPromo, RecordKind, SourceCheck } from "../types";
import type { MerchLine } from "@/types/domain";
import { parseAccFocus, parseDashTarget, parsePromo, parseTracker } from "@/lib/parsers/extras";
import { generateExtras, generateMonth } from "./generate";
import type { SohSnapshot } from "@/types/soh";
import type { SohHistory } from "@/types/stockLedger";
import type { SamsungPromo } from "@/types/samsungPromo";
import type { PwpPromo } from "@/types/pwpPromo";
import type { BankPromo, BankPromoLetter } from "@/types/bankPromo";
import type { DraPack, DraSnapshot } from "@/types/dra";
import type { PriceList } from "@/types/pricelist";
import type { PriceListInput } from "../types";
import type { AccPriceList } from "@/types/accPrice";
import type { StokanEvent, StokanItem, StokanSession } from "@/types/stokan";
import type { AccessEntry } from "@/types/access";
import type { PriceChange } from "@/lib/domain/priceHistory";

/**
 * In-memory data source with synthetic data — local development only.
 * Writes live until the dev server restarts.
 */
interface Store {
  months: MonthEntry[];
  rules: Partial<BusinessRules>;
  traffic: TrafficEntry[];
  users: AppUser[];
  audit: AuditEntry[];
  access: AccessEntry[];
  priceHistory: PriceChange[];
  history: Record<string, { rows: MerchLine[]; source: string; updatedAt: string; updatedBy: string }>;
  records: AppRecord[];
  soh: SohSnapshot | null;
  priceList: PriceList | null;
  accPrice: AccPriceList | null;
  stokan: StokanSession[];
  stokanItems: Record<string, StokanItem[]>;
  stokanLog: Record<string, StokanEvent[]>;
  samsungPromo: SamsungPromo | null;
  dra?: DraSnapshot | null;
  pwpPromo?: PwpPromo | null;
  bankPromo?: BankPromoLetter[];
  rawPromo?: RawPromo;
}

const g = globalThis as unknown as { __fixtureStore?: Store };

function store(): Store {
  if (g.__fixtureStore) return g.__fixtureStore;
  const today = todayIn(appConfig().timeZone);
  const cur = today.slice(0, 7);
  const months = [prevMonth(cur), cur].map((m) => ({
    month: m,
    spreadsheetId: `fixture-${m}`,
    label: `Synthetic ${m}`,
    active: true,
    updatedAt: new Date().toISOString(),
    updatedBy: "fixture",
  }));
  // synthetic traffic: ~ 4–6× invoices
  const traffic: TrafficEntry[] = [];
  for (const m of months) {
    const end = m.month === cur ? addDays(today, -1) : monthEnd(m.month);
    for (let d = `${m.month}-01`; d <= end; d = addDays(d, 1)) traffic.push({ date: d, traffic: 60 + ((Number(d.slice(8)) * 37) % 40) });
  }
  g.__fixtureStore = { months, rules: {}, traffic, users: [], audit: [], access: [], priceHistory: [], history: {}, records: [], soh: null, priceList: null, accPrice: null, stokan: [], stokanItems: {}, stokanLog: {}, samsungPromo: null };
  return g.__fixtureStore;
}

export class FixtureSource implements DataSource {
  readonly kind = "fixture" as const;

  async listMonths() {
    return [...store().months].sort((a, b) => b.month.localeCompare(a.month));
  }
  async saveMonth(entry: MonthEntry) {
    const s = store();
    s.months = [...s.months.filter((m) => m.month !== entry.month), entry];
  }
  async checkSource(spreadsheetId: string): Promise<SourceCheck> {
    return { title: `Synthetic (${spreadsheetId})`, sheets: ["Control MR &SP", "Target Store"], hasSales: true, hasTarget: true };
  }
  async loadMonth(entry: MonthEntry): Promise<MonthRaw> {
    const today = todayIn(appConfig().timeZone);
    // data imported up to yesterday, like the real monthly file
    const last = entry.month === today.slice(0, 7) ? addDays(today, -1) : monthEnd(entry.month);
    const { control, target } = generateMonth(entry.month, last);
    const x = generateExtras(entry.month, last);
    const tgt = parseTargetStore(target, entry.month);
    // tab "Dashboard" B6:G17 as the real file lays it out: title row, header row, staff rows, Total
    const groups = ["Apple", "Android", "ACC", "VAS"] as const;
    const dash = [
      ["", "Target"],
      ["", "Apple", "Android", "Accesories", "VAS", "Total"],
      ...tgt.staff.map((st) => [st.name, ...groups.map((g) => st.byGroup[g]), groups.reduce((a, g) => a + st.byGroup[g], 0)]),
      ["Total", ...groups.map((g) => tgt.byGroup[g]), tgt.total],
    ];
    return {
      control: parseControlSheet(control, entry.month),
      target: tgt,
      sourceTitle: `Synthetic data ${entry.month}`,
      errors: [],
      extras: {
        cx: parseTracker(x.tracker, entry.month, "CX"),
        gr: parseTracker(x.tracker, entry.month, "GR"),
        promo: parsePromo(x.promo),
        sheetTraffic: [],
        accFocus: parseAccFocus(x.accFocus),
        dashTarget: parseDashTarget(dash),
        tabs: ["CX&GR Tracker", "Rekap Promo", "Data - Akeno", "Dashboard"],
        warnings: [],
      },
    };
  }
  async getRuleOverrides() {
    return store().rules;
  }
  async saveRuleOverrides(o: Partial<BusinessRules>) {
    store().rules = o;
  }
  async getTraffic(month: MonthKey) {
    return store().traffic.filter((t) => t.date.startsWith(month));
  }
  async saveTraffic(month: MonthKey, entries: TrafficEntry[]) {
    const s = store();
    s.traffic = [...s.traffic.filter((t) => !t.date.startsWith(month)), ...entries.filter((e) => e.traffic > 0)];
  }
  async listUsers() {
    return store().users;
  }
  async saveUser(user: AppUser) {
    const s = store();
    s.users = [...s.users.filter((u) => u.nik !== user.nik), { ...user, role: user.role === "promotor" ? "promotor" : "viewer" }];
  }
  async listRecords(kind: RecordKind, prefix: string) {
    return store().records.filter((r) => r.kind === kind && r.date.startsWith(prefix));
  }
  async saveRecords(kind: RecordKind, date: string, rows: Array<Pick<AppRecord, "key" | "data">>, by: string) {
    const s = store();
    const now = new Date().toISOString();
    s.records = [...s.records.filter((r) => !(r.kind === kind && r.date === date)), ...rows.map((x) => ({ kind, date, key: x.key, data: x.data, updatedAt: now, updatedBy: by }))];
  }
  async getDra() {
    return store().dra ?? null;
  }
  async saveDra(pack: DraPack, by: string) {
    store().dra = { ...pack, updatedAt: new Date().toISOString(), updatedBy: by };
  }
  async getSoh() {
    return store().soh;
  }
  async saveSoh(snap: Omit<SohSnapshot, "updatedAt" | "updatedBy">, by: string) {
    store().soh = { ...snap, updatedAt: new Date().toISOString(), updatedBy: by };
  }
  async getSamsungPromo() {
    return store().samsungPromo;
  }
  async getSohHistory(): Promise<SohHistory> {
    return (globalThis as unknown as { __sohHist?: SohHistory }).__sohHist ?? { snapshots: [], names: {} };
  }
  async saveSohHistory(date: string, items: Array<{ article: string; category: string; description: string; qty: number }>, keep: number) {
    const h = await this.getSohHistory();
    const qty: Record<string, number> = {};
    for (const x of items) qty[x.article] = (qty[x.article] ?? 0) + x.qty;
    const snapshots = [...h.snapshots.filter((s) => s.date !== date), { date, qty }].sort((a, b) => a.date.localeCompare(b.date)).slice(-keep);
    const names = { ...h.names };
    for (const x of items) names[x.article] = { category: x.category, description: x.description };
    (globalThis as unknown as { __sohHist?: SohHistory }).__sohHist = { snapshots, names };
  }
  async getAiCache(keys: string[]) {
    const c = ((globalThis as unknown as { __aiCache?: Record<string, unknown> }).__aiCache ??= {});
    return Object.fromEntries(keys.filter((k) => k in c).map((k) => [k, c[k]]));
  }
  async putAiCache(entries: Record<string, unknown>) {
    Object.assign(((globalThis as unknown as { __aiCache?: Record<string, unknown> }).__aiCache ??= {}), entries);
  }
  async saveSamsungPromo(promo: Omit<SamsungPromo, "updatedAt" | "updatedBy">, by: string) {
    store().samsungPromo = { ...promo, updatedAt: new Date().toISOString(), updatedBy: by };
  }
  async getPwpPromo() {
    return store().pwpPromo ?? null;
  }

  async savePwpPromo(promo: Omit<PwpPromo, "updatedAt" | "updatedBy">, by: string) {
    store().pwpPromo = { ...promo, updatedAt: new Date().toISOString(), updatedBy: by };
  }

  async getBankPromo(): Promise<BankPromo> {
    return { letters: store().bankPromo ?? [] };
  }

  async saveBankPromo(letters: BankPromoLetter[]) {
    store().bankPromo = letters;
  }

  async getRawPromo(): Promise<RawPromo> {
    return store().rawPromo ?? { source: "", template: [], terms: [], raw: [] };
  }

  async saveRawPromo(input: RawPromo) {
    store().rawPromo = input;
  }

  async listStokan() {
    return [...store().stokan].sort((a, b) => b.id.localeCompare(a.id));
  }
  async saveStokan(x: StokanSession) {
    const s = store();
    s.stokan = [x, ...s.stokan.filter((y) => y.id !== x.id)];
  }
  async getStokanItems(id: string) {
    return store().stokanItems[id] ?? [];
  }
  async saveStokanItems(id: string, items: StokanItem[]) {
    store().stokanItems[id] = items;
  }
  async getStokanLog(id: string) {
    return store().stokanLog[id] ?? [];
  }
  async appendStokanLog(id: string, events: StokanEvent[]) {
    const s = store();
    (s.stokanLog[id] ??= []).push(...events);
  }
  async pruneStokanLog(keep: string[]) {
    const s = store();
    for (const k of Object.keys(s.stokanLog)) if (!keep.includes(k)) delete s.stokanLog[k];
  }
  async getAccPriceList() {
    return store().accPrice;
  }
  async saveAccPriceList(list: Omit<AccPriceList, "updatedAt" | "updatedBy">, by: string) {
    store().accPrice = { ...list, updatedAt: new Date().toISOString(), updatedBy: by };
  }
  async getPriceList() {
    return store().priceList;
  }
  async savePriceList(input: PriceListInput, _by: string) {
    const s = store();
    const now = new Date().toISOString();
    const prev = s.priceList ?? { dates: {}, items: [], qoala: [], source: {}, updatedAt: {} };
    const next: PriceList = {
      dates: { ...prev.dates },
      items: [...prev.items.filter((x) => !input.kinds.includes(x.kind)), ...input.items],
      qoala: input.qoala.length ? input.qoala : prev.qoala,
      source: { ...prev.source },
      updatedAt: { ...prev.updatedAt },
    };
    for (const k of input.kinds) {
      next.dates[k] = input.date;
      next.source[k] = input.source;
      next.updatedAt[k] = now;
    }
    s.priceList = next;
  }
  async audit(entry: Omit<AuditEntry, "ts">) {
    store().audit.push({ ts: new Date().toISOString(), ...entry });
  }
  async listHistory(): Promise<HistorySummary[]> {
    return Object.entries(store().history)
      .map(([month, h]) => ({ month, firstDate: h.rows.map((x) => x.date).sort()[0] ?? "", lastDate: h.rows.map((x) => x.date).sort().at(-1) ?? "", lines: h.rows.length, qty: h.rows.reduce((a, x) => a + x.qty, 0), net: h.rows.reduce((a, x) => a + x.net, 0), source: h.source, updatedAt: h.updatedAt, updatedBy: h.updatedBy }))
      .sort((a, b) => b.month.localeCompare(a.month));
  }
  async getHistory(month: MonthKey) {
    return store().history[month]?.rows ?? [];
  }
  async saveHistory(months: HistoryInput[], by: string) {
    for (const m of months) store().history[m.month] = { rows: m.rows, source: m.source, updatedAt: new Date().toISOString(), updatedBy: by };
  }
  async logPriceChanges(lines: PriceChange[]) {
    store().priceHistory.push(...lines);
  }
  async listPriceChanges(limit: number) {
    return store().priceHistory.slice(-limit).reverse();
  }
  async logAccess(entries: AccessEntry[]) {
    store().access.push(...entries);
  }
  async listAccess(limit: number) {
    return [...store().access].sort((a, b) => b.ts.localeCompare(a.ts)).slice(0, limit);
  }
}
