import "server-only";
import { appConfig } from "@/config/app";
import type { BusinessRules } from "@/config/business";
import { normalizeText, parseDate, parseNumber } from "@/lib/domain/normalize";
import { parseControlSheet, type Grid } from "@/lib/parsers/controlSheet";
import { parseTargetStore } from "@/lib/parsers/targetStore";
import type { MonthKey, TrafficEntry } from "@/types/domain";
import type { AppRecord, AppUser, AuditEntry, DataSource, HistoryInput, HistorySummary, MonthEntry, MonthRaw, RawPromo, RecordKind, SourceCheck } from "../types";
import { TEMPLATE_HEADER } from "@/lib/parsers/promoTemplate";
import type { MerchLine } from "@/types/domain";
import { parseAccFocus, parseDashTarget, parsePicAcc, parsePromo, parseStaffNotes, parseTracker, parseTrackerSummary, parseTrafficTab } from "@/lib/parsers/extras";
import type { MonthExtras } from "@/types/extras";
import type { SohSnapshot } from "@/types/soh";
import type { SohHistory } from "@/types/stockLedger";
import type { PriceItem, PriceKind, PriceList } from "@/types/pricelist";
import type { PriceListInput } from "../types";
import type { AccPriceItem, AccPriceList } from "@/types/accPrice";
import type { StokanEvent, StokanItem, StokanSession } from "@/types/stokan";
import type { SamsungPromo } from "@/types/samsungPromo";
import type { PwpPromo } from "@/types/pwpPromo";
import type { BankPromo, BankPromoLetter } from "@/types/bankPromo";
import type { DraPack, DraSnapshot } from "@/types/dra";
import type { AccessEntry, AccessEvent } from "@/types/access";
import type { PriceChange, PriceChangeType } from "@/lib/domain/priceHistory";
import { ACCESS_EVENTS } from "@/types/access";

/** Optional tabs of the monthly sheet. */
export const EXTRA_TABS = { tracker: "CX&GR Tracker", promo: "Rekap Promo", traffic: "Traffic", accFocus: "Data - Akeno", picAcc: "PIC ACC", monitoring: "Monitoring Staff" } as const;
/** Characters of the DRA JSON per APP_DRA cell (Sheets allows 50,000). */
const DRA_CHUNK = 45_000;
/** Monthly file tab "Dashboard": the target table sits at B6:G17. */
export const DASHBOARD_TAB = { name: "Dashboard", range: "B6:G17" } as const;
import { SheetsError, addTab, appendRows, clearRange, getSpreadsheetMeta, readTab, readTabs, writeRange } from "./client";

/** Master-sheet tabs owned by the app. Header order = column order. */
export const MASTER_TABS = {
  months: { name: "APP_Months", header: ["month", "spreadsheetId", "label", "active", "updatedAt", "updatedBy"] },
  settings: { name: "APP_Settings", header: ["key", "value", "updatedAt"] },
  users: { name: "APP_Users", header: ["nik", "name", "role", "passwordHash", "active"] },
  traffic: { name: "APP_Traffic", header: ["date", "traffic", "updatedAt", "updatedBy"] },
  audit: { name: "APP_Audit", header: ["ts", "nik", "action", "detail"] },
  history: { name: "APP_History", header: ["month", "date", "brand", "division", "group", "category", "article", "description", "qty", "discount", "net", "source", "updatedAt", "updatedBy"] },
  priceHistory: { name: "APP_PriceHistory", header: ["ts", "kind", "date", "prevDate", "brand", "series", "name", "change", "oldNormal", "newNormal", "oldPromo", "newPromo", "oldCredit", "newCredit", "oldStatus", "newStatus", "by"] },
  access: { name: "APP_Access", header: ["ts", "nik", "name", "role", "event", "path", "ip", "location", "device", "deviceId"] },
  records: { name: "APP_Records", header: ["kind", "date", "key", "data", "updatedAt", "updatedBy"] },
  dra: { name: "APP_DRA", header: ["part", "data", "updatedAt", "updatedBy"] },
  soh: { name: "APP_SOH", header: ["category", "article", "description", "qty", "date", "source", "updatedAt", "updatedBy", "price", "barcode"] },
  priceList: { name: "APP_PriceList", header: ["kind", "brand", "series", "name", "normal", "promo", "status", "extra", "date", "source", "updatedAt", "updatedBy"] },
  accPrice: { name: "APP_AccPrice", header: ["article", "brand", "description", "category", "srp", "current", "price", "remark", "date", "source", "updatedAt", "updatedBy"] },
  stokan: { name: "APP_Stokan", header: ["id", "label", "mode", "status", "startedAt", "startedBy", "sohDate", "sohUpdatedAt", "staff", "recountAt", "closedAt", "summary"] },
  stokanItem: { name: "APP_StokanItem", header: ["session", "article", "description", "brand", "category", "expected", "price", "assignee", "recount", "barcodes", "reason", "final"] },
  stokanLog: { name: "APP_StokanLog", header: ["session", "id", "ts", "nik", "name", "article", "code", "kind", "value", "phase"] },
  samsungPromo: { name: "APP_SamsungPromo", header: ["kind", "data", "source", "updatedAt", "updatedBy"] },
  pwpPromo: { name: "APP_PwpPromo", header: ["kind", "data", "source", "updatedAt", "updatedBy"] },
  sohHistory: { name: "APP_SohHistory", header: ["date", "part", "data", "updatedAt"] },
  aiCache: { name: "APP_AiCache", header: ["key", "data", "updatedAt"] },
  bankPromo: { name: "APP_BankPromo", header: ["id", "data", "source", "updatedAt", "updatedBy"] },
} as const;

type TabKey = keyof typeof MASTER_TABS;

/** Rows per write request when rewriting a tab. */
const REWRITE_BLOCK = 5000;

const bool = (v: unknown) => v === true || /^(true|ya|yes|1)$/i.test(normalizeText(v));

export const RAW_PROMO_TAB = "Raw Promo";
const rawPromoHeader = (source: string) => [...TEMPLATE_HEADER, "", "Syarat & Ketentuan", "", `RAW: ${source || "(isi file asli muncul di sini)"}`];

function toObjects(grid: Grid): Array<Record<string, unknown>> {
  const [head, ...rows] = grid;
  if (!head) return [];
  const keys = head.map((h) => normalizeText(h));
  return rows
    .filter((r) => r.some((c) => normalizeText(c) !== ""))
    .map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? ""])));
}

export class SheetsSource implements DataSource {
  readonly kind = "sheets" as const;
  private ensured: Promise<void> | null = null;

  private get master() {
    return appConfig().masterSheetId;
  }

  /** Creates missing APP_* tabs once per server instance. */
  private ensureTabs(): Promise<void> {
    if (!this.ensured) {
      this.ensured = (async () => {
        const meta = await getSpreadsheetMeta(this.master);
        for (const t of Object.values(MASTER_TABS)) {
          if (meta.sheets.includes(t.name)) continue;
          // another server instance may create the same tab at the same moment — that's fine
          await addTab(this.master, t.name, [...t.header]).catch((e: unknown) => {
            if (!/already exists/i.test((e as Error).message)) throw e;
          });
        }
      })().catch((e) => {
        this.ensured = null;
        throw e;
      });
    }
    return this.ensured;
  }

  /**
   * Reads a master tab directly; only when the tab is missing (fresh master sheet,
   * Sheets answers 400) are the APP_* tabs created. Saves a metadata round trip
   * on every cold start.
   */
  private async rows(tab: TabKey) {
    const name = MASTER_TABS[tab].name;
    try {
      return toObjects(await readTab(this.master, name));
    } catch (e) {
      if (!(e instanceof SheetsError) || e.status !== 400) throw e;
      // the tab list may have been checked before this tab existed in MASTER_TABS — check again
      this.ensured = null;
      await this.ensureTabs();
      return toObjects(await readTab(this.master, name));
    }
  }

  /**
   * Small tables are rewritten whole: overwrite from row 2, then clear the rows below the new end.
   * Writing first means a failed write leaves the old data in place instead of an empty tab.
   */
  private async rewrite(tab: TabKey, rows: unknown[][], withHeader = false) {
    await this.ensureTabs();
    const t = MASTER_TABS[tab];
    const width = t.header.length;
    // a column added to the tab later (e.g. APP_SOH "price") needs the header row rewritten too
    if (withHeader) await writeRange(this.master, t.name, "A1", [[...t.header]]);
    // pad every row to the header width so leftover cells of a longer old row are overwritten too
    const padded = rows.map((r) => [...r, ...Array(Math.max(0, width - r.length)).fill("")]);
    // big tabs (sales history: 10k+ rows) go in blocks so a single request stays small
    for (let i = 0; i < padded.length; i += REWRITE_BLOCK) await writeRange(this.master, t.name, `A${i + 2}`, padded.slice(i, i + REWRITE_BLOCK));
    try {
      await clearRange(this.master, t.name, `A${rows.length + 2}:Z`);
    } catch (e) {
      // the write grew the tab to exactly its new end: there is nothing below to clear
      if (!(e instanceof SheetsError && /exceeds grid limits/i.test(e.message))) throw e;
    }
  }

  async listMonths(): Promise<MonthEntry[]> {
    return (await this.rows("months"))
      .map((r) => ({
        month: normalizeText(r.month),
        spreadsheetId: normalizeText(r.spreadsheetId),
        label: normalizeText(r.label),
        active: r.active === "" ? true : bool(r.active),
        updatedAt: normalizeText(r.updatedAt),
        updatedBy: normalizeText(r.updatedBy),
      }))
      .filter((m) => /^\d{4}-\d{2}$/.test(m.month) && m.spreadsheetId)
      .sort((a, b) => b.month.localeCompare(a.month));
  }

  async saveMonth(entry: MonthEntry): Promise<void> {
    const all = (await this.listMonths()).filter((m) => m.month !== entry.month);
    all.push(entry);
    all.sort((a, b) => a.month.localeCompare(b.month));
    await this.rewrite("months", all.map((m) => [m.month, m.spreadsheetId, m.label, m.active, m.updatedAt, m.updatedBy]));
  }

  async checkSource(spreadsheetId: string): Promise<SourceCheck> {
    const cfg = appConfig();
    const meta = await getSpreadsheetMeta(spreadsheetId);
    return { ...meta, hasSales: meta.sheets.includes(cfg.salesSheetName), hasTarget: meta.sheets.includes(cfg.targetSheetName) };
  }

  async loadMonth(entry: MonthEntry): Promise<MonthRaw> {
    const cfg = appConfig();
    const meta = await this.checkSource(entry.spreadsheetId);
    if (!meta.hasSales) throw new Error(`Tab '${cfg.salesSheetName}' tidak ada di file "${meta.title}"`);
    const optional = Object.values(EXTRA_TABS).filter((x) => meta.sheets.includes(x));
    const tabs = [...(meta.hasTarget ? [cfg.salesSheetName, cfg.targetSheetName] : [cfg.salesSheetName]), ...optional];
    // target table of tab "Dashboard" (B6:G17) — read alongside; a failure only adds a warning
    const dash = meta.sheets.includes(DASHBOARD_TAB.name)
      ? readTab(entry.spreadsheetId, DASHBOARD_TAB.name, DASHBOARD_TAB.range).then((g) => ({ g }), (e: unknown) => ({ e: e as Error }))
      : Promise.resolve(null);
    const [grids, dashRes] = await Promise.all([readTabs(entry.spreadsheetId, tabs), dash]);
    const errors: string[] = [];
    const control = parseControlSheet(grids[cfg.salesSheetName], entry.month);
    let target = null;
    if (meta.hasTarget) {
      try {
        target = parseTargetStore(grids[cfg.targetSheetName], entry.month);
      } catch (e) {
        errors.push(`Target Store gagal dibaca: ${(e as Error).message}`);
      }
    } else errors.push(`Tab '${cfg.targetSheetName}' tidak ada — target dianggap 0`);
    const extras: MonthExtras = { cx: null, gr: null, promo: null, sheetTraffic: [], tabs: optional, warnings: [] };
    try {
      if (grids[EXTRA_TABS.tracker]) {
        extras.cx = parseTracker(grids[EXTRA_TABS.tracker], entry.month, "CX");
        extras.gr = parseTracker(grids[EXTRA_TABS.tracker], entry.month, "GR");
        extras.nm = parseTracker(grids[EXTRA_TABS.tracker], entry.month, "NM");
        extras.tryOn = parseTrackerSummary(grids[EXTRA_TABS.tracker], "Total Try On");
        extras.cxSum = parseTrackerSummary(grids[EXTRA_TABS.tracker], "Total CX");
        extras.grSum = parseTrackerSummary(grids[EXTRA_TABS.tracker], "Total GR");
        extras.nmSum = parseTrackerSummary(grids[EXTRA_TABS.tracker], "Total New Member");
      }
      if (grids[EXTRA_TABS.monitoring]) extras.staffNotes = parseStaffNotes(grids[EXTRA_TABS.monitoring]);
      if (grids[EXTRA_TABS.promo]) extras.promo = parsePromo(grids[EXTRA_TABS.promo]);
      if (grids[EXTRA_TABS.traffic]) extras.sheetTraffic = parseTrafficTab(grids[EXTRA_TABS.traffic], entry.month);
    } catch (e) {
      extras.warnings.push(`Tab tambahan gagal dibaca: ${(e as Error).message}`);
    }
    try {
      extras.accFocus = grids[EXTRA_TABS.accFocus] ? parseAccFocus(grids[EXTRA_TABS.accFocus]) : null;
    } catch (e) {
      extras.warnings.push(`Leaderboard ACC Fokus gagal dibaca: ${(e as Error).message}`);
    }
    try {
      extras.picAcc = grids[EXTRA_TABS.picAcc] ? parsePicAcc(grids[EXTRA_TABS.picAcc]) : null;
    } catch (e) {
      extras.warnings.push(`Tab PIC ACC gagal dibaca: ${(e as Error).message}`);
    }
    if (!dashRes) extras.dashTarget = null;
    else if ("e" in dashRes) extras.warnings.push(`Tabel target tab Dashboard gagal dibaca: ${dashRes.e.message}`);
    else {
      try {
        extras.dashTarget = parseDashTarget(dashRes.g);
      } catch (e) {
        extras.warnings.push(`Tabel target tab Dashboard gagal dibaca: ${(e as Error).message}`);
      }
    }
    return { control, target, sourceTitle: meta.title, errors, extras };
  }

  async getRuleOverrides(): Promise<Partial<BusinessRules>> {
    const row = (await this.rows("settings")).find((r) => normalizeText(r.key) === "rules");
    if (!row) return {};
    try {
      return JSON.parse(String(row.value)) as Partial<BusinessRules>;
    } catch {
      return {};
    }
  }

  async saveRuleOverrides(overrides: Partial<BusinessRules>): Promise<void> {
    const rows = (await this.rows("settings")).filter((r) => normalizeText(r.key) !== "rules");
    const out = rows.map((r) => [r.key, r.value, r.updatedAt]);
    out.push(["rules", JSON.stringify(overrides), new Date().toISOString()]);
    await this.rewrite("settings", out);
  }

  async getTraffic(month: MonthKey): Promise<TrafficEntry[]> {
    return (await this.rows("traffic"))
      .map((r) => ({ date: parseDate(r.date) ?? "", traffic: parseNumber(r.traffic) }))
      .filter((t) => t.date.startsWith(month));
  }

  async saveTraffic(month: MonthKey, entries: TrafficEntry[], by: string): Promise<void> {
    const now = new Date().toISOString();
    const keep = (await this.rows("traffic")).filter((r) => !(parseDate(r.date) ?? "").startsWith(month));
    const out: unknown[][] = keep.map((r) => [parseDate(r.date) ?? normalizeText(r.date), r.traffic, r.updatedAt, r.updatedBy]);
    for (const e of entries) if (e.traffic > 0) out.push([e.date, e.traffic, now, by]);
    out.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    await this.rewrite("traffic", out);
  }

  async listUsers(): Promise<AppUser[]> {
    return (await this.rows("users"))
      .map((r) => ({
        nik: normalizeText(r.nik),
        name: normalizeText(r.name),
        // admin is env-only; a sheet row can never grant admin
        role: (normalizeText(r.role).toLowerCase() === "promotor" ? "promotor" : "viewer") as AppUser["role"],
        passwordHash: normalizeText(r.passwordHash),
        active: r.active === "" ? true : bool(r.active),
      }))
      .filter((u) => u.nik);
  }

  async saveUser(user: AppUser): Promise<void> {
    const all = (await this.listUsers()).filter((u) => u.nik !== user.nik);
    all.push(user);
    await this.rewrite("users", all.map((u) => [u.nik, u.name, u.role === "promotor" ? "promotor" : "viewer", u.passwordHash, u.active]));
  }

  async listRecords(kind: RecordKind, prefix: string): Promise<AppRecord[]> {
    return (await this.rows("records")).map(toRecord).filter((r): r is AppRecord => !!r && r.kind === kind && r.date.startsWith(prefix));
  }

  async saveRecords(kind: RecordKind, date: string, rows: Array<Pick<AppRecord, "key" | "data">>, by: string): Promise<void> {
    const now = new Date().toISOString();
    const keep = (await this.rows("records")).filter((r) => !(normalizeText(r.kind) === kind && normalizeText(r.date) === date));
    const out: unknown[][] = keep.map((r) => [r.kind, r.date, r.key, r.data, r.updatedAt, r.updatedBy]);
    for (const x of rows) out.push([kind, date, x.key, JSON.stringify(x.data), now, by]);
    out.sort((a, b) => String(a[1]).localeCompare(String(b[1])) || String(a[0]).localeCompare(String(b[0])));
    await this.rewrite("records", out);
  }

  async getDra(): Promise<DraSnapshot | null> {
    const rows = (await this.rows("dra")).filter((r) => normalizeText(r.data)).sort((a, b) => Number(a.part) - Number(b.part));
    if (!rows.length) return null;
    // every chunk starts with "~" so Sheets never turns a chunk into a number
    const json = rows.map((r) => String(r.data).replace(/^~/, "")).join("");
    const pack = JSON.parse(json) as DraPack;
    return { ...pack, updatedAt: normalizeText(rows[0].updatedAt), updatedBy: normalizeText(rows[0].updatedBy) };
  }

  async saveDra(pack: DraPack, by: string): Promise<void> {
    const json = JSON.stringify(pack);
    const now = new Date().toISOString();
    const out: unknown[][] = [];
    for (let i = 0, part = 1; i < json.length; i += DRA_CHUNK, part++) out.push([part, `~${json.slice(i, i + DRA_CHUNK)}`, now, by]);
    await this.rewrite("dra", out, true);
  }

  async getSoh(): Promise<SohSnapshot | null> {
    const rows = (await this.rows("soh")).filter((r) => normalizeText(r.article));
    if (!rows.length) return null;
    const first = rows[0];
    const items = rows.map((r) => {
      const price = parseNumber(r.price);
      const barcodes = normalizeText(r.barcode).split(" ").filter(Boolean);
      return { category: normalizeText(r.category), article: normalizeText(r.article), description: normalizeText(r.description), qty: parseNumber(r.qty), ...(price > 0 ? { price } : {}), ...(barcodes.length ? { barcodes } : {}) };
    });
    return {
      date: parseDate(first.date),
      categories: [...new Set(items.map((x) => x.category))],
      items,
      source: normalizeText(first.source),
      updatedAt: normalizeText(first.updatedAt),
      updatedBy: normalizeText(first.updatedBy),
    };
  }

  async saveSoh(snap: Omit<SohSnapshot, "updatedAt" | "updatedBy">, by: string): Promise<void> {
    const now = new Date().toISOString();
    await this.rewrite("soh", snap.items.map((x) => [x.category, x.article, x.description, x.qty, snap.date ?? "", snap.source, now, by, x.price ?? "", x.barcodes?.join(" ") ?? ""]), true);
  }

  async getPriceList(): Promise<PriceList | null> {
    const rows = await this.rows("priceList");
    if (!rows.length) return null;
    const out: PriceList = { dates: {}, items: [], qoala: [], source: {}, updatedAt: {} };
    for (const r of rows) {
      const kind = normalizeText(r.kind);
      if (kind === "qoala") {
        let fees: Record<string, number> = {};
        try {
          fees = JSON.parse(String(r.extra || "{}"));
        } catch {}
        out.qoala.push({ tier: normalizeText(r.brand), range: normalizeText(r.series), fees });
        continue;
      }
      if (kind !== "apple" && kind !== "android") continue;
      const k = kind as PriceKind;
      const item: PriceItem = { kind: k, brand: normalizeText(r.brand), series: normalizeText(r.series), name: normalizeText(r.name), normal: parseNumber(r.normal), promo: parseNumber(r.promo), status: normalizeText(r.status) || "ACTIVE" };
      // Apple rows keep the installment price + bracket note as JSON in `extra`
      try {
        const x = r.extra ? (JSON.parse(String(r.extra)) as { credit?: unknown; note?: unknown; articles?: unknown }) : {};
        if (typeof x.credit === "number" && Number.isFinite(x.credit)) item.credit = x.credit;
        if (typeof x.note === "string" && x.note) item.note = x.note;
        if (Array.isArray(x.articles)) item.articles = x.articles.filter((a): a is string => typeof a === "string" && !!a);
      } catch {}
      out.items.push(item);
      out.dates[k] ??= parseDate(r.date);
      out.source[k] ??= normalizeText(r.source);
      out.updatedAt[k] ??= normalizeText(r.updatedAt);
    }
    return out.items.length || out.qoala.length ? out : null;
  }

  async savePriceList(input: PriceListInput, by: string): Promise<void> {
    const now = new Date().toISOString();
    const replaceQoala = input.qoala.length > 0;
    const keep = (await this.rows("priceList")).filter((r) => {
      const k = normalizeText(r.kind);
      return k === "qoala" ? !replaceQoala : !input.kinds.includes(k as PriceKind);
    });
    const out: unknown[][] = keep.map((r) => MASTER_TABS.priceList.header.map((h) => r[h] ?? ""));
    const extra = (x: PriceItem) =>
      x.credit != null || x.note || x.articles?.length
        ? JSON.stringify({ ...(x.credit != null ? { credit: x.credit } : {}), ...(x.note ? { note: x.note } : {}), ...(x.articles?.length ? { articles: x.articles } : {}) })
        : "";
    for (const x of input.items) out.push([x.kind, x.brand, x.series, x.name, x.normal, x.promo, x.status, extra(x), input.date ?? "", input.source, now, by]);
    for (const q of input.qoala) out.push(["qoala", q.tier, q.range, "", "", "", "", JSON.stringify(q.fees), input.date ?? "", input.source, now, by]);
    await this.rewrite("priceList", out);
  }

  async listStokan(): Promise<StokanSession[]> {
    const json = <T,>(v: unknown, d: T): T => {
      try {
        return v ? (JSON.parse(String(v)) as T) : d;
      } catch {
        return d;
      }
    };
    return (await this.rows("stokan"))
      .map((r) => ({
        id: normalizeText(r.id),
        label: normalizeText(r.label),
        mode: (normalizeText(r.mode) === "full" ? "full" : "rolling") as StokanSession["mode"],
        status: (normalizeText(r.status) || "count") as StokanSession["status"],
        startedAt: normalizeText(r.startedAt),
        startedBy: normalizeText(r.startedBy),
        sohDate: parseDate(r.sohDate),
        sohUpdatedAt: normalizeText(r.sohUpdatedAt),
        staff: json<StokanSession["staff"]>(r.staff, []),
        ...(normalizeText(r.recountAt) ? { recountAt: normalizeText(r.recountAt) } : {}),
        ...(normalizeText(r.closedAt) ? { closedAt: normalizeText(r.closedAt) } : {}),
        ...(normalizeText(r.summary) ? { summary: json<NonNullable<StokanSession["summary"]>>(r.summary, { items: 0, matched: 0, diff: 0, diffValue: 0, units: 0, counted: 0 }) } : {}),
      }))
      .filter((x) => x.id)
      .sort((a, b) => b.id.localeCompare(a.id));
  }

  async saveStokan(x: StokanSession): Promise<void> {
    const all = [x, ...(await this.listStokan()).filter((s) => s.id !== x.id)].sort((a, b) => b.id.localeCompare(a.id)).slice(0, 60);
    await this.rewrite("stokan", all.map((s) => [s.id, s.label, s.mode, s.status, s.startedAt, s.startedBy, s.sohDate ?? "", s.sohUpdatedAt, JSON.stringify(s.staff), s.recountAt ?? "", s.closedAt ?? "", s.summary ? JSON.stringify(s.summary) : ""]));
  }

  async getStokanItems(sessionId: string): Promise<StokanItem[]> {
    return (await this.rows("stokanItem"))
      .filter((r) => normalizeText(r.session) === sessionId)
      .map((r) => {
        const bc = normalizeText(r.barcodes).split(" ").filter(Boolean);
        const fin = normalizeText(r.final);
        return {
          article: normalizeText(r.article),
          description: normalizeText(r.description),
          brand: normalizeText(r.brand),
          category: normalizeText(r.category),
          expected: parseNumber(r.expected),
          price: parseNumber(r.price),
          assignee: normalizeText(r.assignee),
          ...(normalizeText(r.recount) ? { recount: normalizeText(r.recount) } : {}),
          ...(bc.length ? { barcodes: bc } : {}),
          reason: (normalizeText(r.reason) || "full") as StokanItem["reason"],
          ...(fin !== "" ? { final: parseNumber(fin) } : {}),
        };
      });
  }

  async saveStokanItems(sessionId: string, items: StokanItem[]): Promise<void> {
    const header = MASTER_TABS.stokanItem.header;
    const old = (await this.rows("stokanItem")).filter((r) => normalizeText(r.session) && normalizeText(r.session) !== sessionId);
    // history: keep the items of the 12 newest other sessions (previous differences pick next week's articles)
    const keep = new Set([...new Set(old.map((r) => normalizeText(r.session)))].sort().reverse().slice(0, 12));
    const out: unknown[][] = old.filter((r) => keep.has(normalizeText(r.session))).map((r) => header.map((h) => r[h] ?? ""));
    for (const x of items) out.push([sessionId, x.article, x.description, x.brand, x.category, x.expected, x.price, x.assignee, x.recount ?? "", x.barcodes?.join(" ") ?? "", x.reason, x.final ?? ""]);
    await this.rewrite("stokanItem", out);
  }

  async getStokanLog(sessionId: string): Promise<StokanEvent[]> {
    return (await this.rows("stokanLog"))
      .filter((r) => normalizeText(r.session) === sessionId)
      .map((r) => {
        const code = normalizeText(r.code);
        return { id: normalizeText(r.id), ts: normalizeText(r.ts), nik: normalizeText(r.nik), name: normalizeText(r.name), article: normalizeText(r.article), ...(code ? { code } : {}), kind: normalizeText(r.kind) as StokanEvent["kind"], value: parseNumber(r.value), phase: (normalizeText(r.phase) === "recount" ? "recount" : "count") as StokanEvent["phase"] };
      });
  }

  async appendStokanLog(sessionId: string, events: StokanEvent[]): Promise<void> {
    if (!events.length) return;
    const t = MASTER_TABS.stokanLog.name;
    const rows = events.map((e) => [sessionId, e.id, e.ts, e.nik, e.name, e.article, e.code ?? "", e.kind, e.value, e.phase]);
    try {
      await appendRows(this.master, t, rows);
    } catch (e) {
      if (!(e instanceof SheetsError) || e.status !== 400) throw e;
      this.ensured = null;
      await this.ensureTabs();
      await appendRows(this.master, t, rows);
    }
  }

  async pruneStokanLog(keep: string[]): Promise<void> {
    const header = MASTER_TABS.stokanLog.header;
    const k = new Set(keep);
    const rows = await this.rows("stokanLog");
    const out = rows.filter((r) => k.has(normalizeText(r.session)));
    if (out.length === rows.length) return;
    await this.rewrite("stokanLog", out.map((r) => header.map((h) => r[h] ?? "")));
  }

  async getAccPriceList(): Promise<AccPriceList | null> {
    const rows = await this.rows("accPrice");
    if (!rows.length) return null;
    const items: AccPriceItem[] = rows
      .map((r) => {
        const remark = normalizeText(r.remark);
        return { article: normalizeText(r.article).toUpperCase(), brand: normalizeText(r.brand), description: normalizeText(r.description), category: normalizeText(r.category), srp: parseNumber(r.srp), current: parseNumber(r.current), price: parseNumber(r.price), ...(remark ? { remark } : {}) };
      })
      .filter((x) => x.article && x.price > 0);
    const first = rows[0];
    return { date: parseDate(first.date), source: normalizeText(first.source), items, updatedAt: normalizeText(first.updatedAt), updatedBy: normalizeText(first.updatedBy) };
  }

  async saveAccPriceList(list: Omit<AccPriceList, "updatedAt" | "updatedBy">, by: string): Promise<void> {
    const now = new Date().toISOString();
    await this.rewrite("accPrice", list.items.map((x) => [x.article, x.brand, x.description, x.category, x.srp, x.current, x.price, x.remark ?? "", list.date ?? "", list.source, now, by]));
  }

  /** One row per program / article / pair / sheet, the record itself as JSON in `data`. */
  async getSamsungPromo(): Promise<SamsungPromo | null> {
    const rows = await this.rows("samsungPromo");
    if (!rows.length) return null;
    const out: SamsungPromo = { title: "", programs: [], articles: [], pairs: [], sheets: [], warnings: [], source: "", updatedAt: "", updatedBy: "" };
    for (const r of rows) {
      let d: unknown;
      try {
        d = JSON.parse(String(r.data || "null"));
      } catch {
        continue;
      }
      if (d == null) continue;
      const kind = normalizeText(r.kind);
      if (kind === "meta") {
        const m = d as { title?: string; warnings?: string[] };
        out.title = String(m.title ?? "");
        out.warnings = Array.isArray(m.warnings) ? m.warnings.map(String) : [];
        out.source = normalizeText(r.source);
        out.updatedAt = normalizeText(r.updatedAt);
        out.updatedBy = normalizeText(r.updatedBy);
      } else if (kind === "program") out.programs.push(d as SamsungPromo["programs"][number]);
      else if (kind === "article") out.articles.push(d as SamsungPromo["articles"][number]);
      else if (kind === "pair") out.pairs.push(d as SamsungPromo["pairs"][number]);
      else if (kind === "sheet") out.sheets.push(d as SamsungPromo["sheets"][number]);
    }
    return out.programs.length || out.articles.length ? out : null;
  }

  async saveSamsungPromo(p: Omit<SamsungPromo, "updatedAt" | "updatedBy">, by: string): Promise<void> {
    const now = new Date().toISOString();
    const row = (kind: string, data: unknown) => [kind, JSON.stringify(data), p.source, now, by];
    await this.rewrite("samsungPromo", [
      row("meta", { title: p.title, warnings: p.warnings }),
      ...p.programs.map((x) => row("program", x)),
      ...p.articles.map((x) => row("article", x)),
      ...p.pairs.map((x) => row("pair", x)),
      ...p.sheets.map((x) => row("sheet", x)),
    ]);
  }
  /**
   * SOH snapshots: per date, rows "part 0, 1, …" holding "ARTICLE=qty;…" (split to stay under the
   * 50k-character cell limit); date "names" holds "ARTICLE\tcategory\tdescription\n…" for every article seen.
   */
  async getSohHistory(): Promise<SohHistory> {
    const byDate = new Map<string, string[]>();
    const names: string[] = [];
    for (const r of await this.rows("sohHistory")) {
      const key = normalizeText(r.date);
      const data = String(r.data ?? "");
      if (key === "names") names.push(data);
      else {
        const d = parseDate(r.date);
        if (d) (byDate.get(d) ?? byDate.set(d, []).get(d)!).push(data);
      }
    }
    return decodeHistory(byDate, names.join("\n"));
  }

  async saveSohHistory(date: string, items: Array<{ article: string; category: string; description: string; qty: number }>, keep: number): Promise<void> {
    const old = await this.getSohHistory();
    const snaps = old.snapshots.filter((s) => s.date !== date);
    const qty: Record<string, number> = {};
    for (const x of items) qty[x.article] = (qty[x.article] ?? 0) + x.qty;
    snaps.push({ date, qty });
    snaps.sort((a, b) => a.date.localeCompare(b.date));
    const kept = snaps.slice(-keep);
    const names = { ...old.names };
    for (const x of items) names[x.article] = { category: x.category, description: x.description };
    const now = new Date().toISOString();
    const out: unknown[][] = [];
    for (const s of kept) chunks(Object.entries(s.qty).map(([a, q]) => `${a}=${q}`), ";").forEach((c, i) => out.push([s.date, i, c, now]));
    chunks(Object.entries(names).map(([a, n]) => `${a}\t${n.category}\t${n.description}`.replace(/\n/g, " ")), "\n").forEach((c, i) => out.push(["names", i, c, now]));
    await this.rewrite("sohHistory", out);
  }

  async getAiCache(keys: string[]): Promise<Record<string, unknown>> {
    const want = new Set(keys);
    const out: Record<string, unknown> = {};
    for (const r of await this.rows("aiCache")) {
      const k = normalizeText(r.key);
      if (!want.has(k)) continue;
      try {
        out[k] = JSON.parse(String(r.data));
      } catch {
        // broken row: read again by AI
      }
    }
    return out;
  }

  async putAiCache(entries: Record<string, unknown>): Promise<void> {
    const now = new Date().toISOString();
    const fresh = Object.entries(entries)
      .map(([k, v]) => [k, JSON.stringify(v), now])
      .filter((r) => r[1].length < 49_000);
    if (!fresh.length) return;
    const keys = new Set(fresh.map((r) => r[0]));
    const old = (await this.rows("aiCache"))
      .filter((r) => !keys.has(normalizeText(r.key)))
      .map((r) => [normalizeText(r.key), String(r.data), normalizeText(r.updatedAt)]);
    // newest first, capped so the tab stays small
    await this.rewrite("aiCache", [...fresh, ...old].slice(0, 600));
  }

  /** One row per program (the program as JSON in `data`) plus a meta row. */
  async getPwpPromo(): Promise<PwpPromo | null> {
    const rows = await this.rows("pwpPromo");
    const out: PwpPromo = { title: "", source: "", programs: [], warnings: [], updatedAt: "", updatedBy: "" };
    for (const r of rows) {
      let d: unknown;
      try {
        d = JSON.parse(String(r.data || "null"));
      } catch {
        continue;
      }
      if (d == null) continue;
      const kind = normalizeText(r.kind);
      if (kind === "meta") {
        const m = d as { title?: string; warnings?: string[] };
        out.title = String(m.title ?? "");
        out.warnings = Array.isArray(m.warnings) ? m.warnings.map(String) : [];
        out.source = normalizeText(r.source);
        out.updatedAt = normalizeText(r.updatedAt);
        out.updatedBy = normalizeText(r.updatedBy);
      } else if (kind === "program") out.programs.push(d as PwpPromo["programs"][number]);
    }
    return out.programs.length ? out : null;
  }

  async savePwpPromo(p: Omit<PwpPromo, "updatedAt" | "updatedBy">, by: string): Promise<void> {
    const now = new Date().toISOString();
    const row = (kind: string, data: unknown) => [kind, JSON.stringify(data), p.source, now, by];
    await this.rewrite("pwpPromo", [row("meta", { title: p.title, warnings: p.warnings }), ...p.programs.map((x) => row("program", x))]);
  }

  /** One row per program letter; the letter itself is JSON in `data` (one cell, max 50.000 characters). */
  async getBankPromo(): Promise<BankPromo> {
    const letters: BankPromoLetter[] = [];
    for (const r of await this.rows("bankPromo")) {
      try {
        const d = JSON.parse(String(r.data || "null")) as BankPromoLetter | null;
        if (d && Array.isArray(d.items)) letters.push({ ...d, source: normalizeText(r.source), updatedAt: normalizeText(r.updatedAt), updatedBy: normalizeText(r.updatedBy) });
        else throw new Error("bad row");
      } catch {
        // unreadable row: keep it as-is so a later save never drops it
        const id = normalizeText(r.id) || `rusak-${letters.length}`;
        letters.push({ id, title: `(tidak terbaca) ${id}`, source: normalizeText(r.source), ranges: [], terms: [], items: [], updatedAt: normalizeText(r.updatedAt), updatedBy: normalizeText(r.updatedBy), deletedAt: "0000", raw: String(r.data ?? "") });
      }
    }
    return { letters };
  }

  async saveBankPromo(letters: BankPromoLetter[]): Promise<void> {
    await this.rewrite("bankPromo", letters.map((l) => [l.id, l.raw ?? JSON.stringify({ ...l, updatedAt: undefined, updatedBy: undefined, source: undefined }), l.source, l.updatedAt, l.updatedBy]));
  }

  /**
   * Tab "Raw Promo" (master sheet): A–P = promo in the template layout (editable), R = S&K,
   * T onwards = raw cells of the last uploaded file. Every upload clears the tab first.
   */
  private async rawPromoTab(): Promise<void> {
    const meta = await getSpreadsheetMeta(this.master);
    if (!meta.sheets.includes(RAW_PROMO_TAB)) {
      await addTab(this.master, RAW_PROMO_TAB, rawPromoHeader("")).catch((e: unknown) => {
        if (!/already exists/i.test((e as Error).message)) throw e;
      });
    }
  }

  async getRawPromo(): Promise<RawPromo> {
    let grid: unknown[][];
    try {
      grid = await readTab(this.master, RAW_PROMO_TAB, "A1:AS");
    } catch (e) {
      if (e instanceof SheetsError && e.status === 400) return { source: "", template: [], terms: [], raw: [] };
      throw e;
    }
    const source = normalizeText(grid[0]?.[19]).replace(/^RAW:\s*/i, "");
    const body = grid.slice(1);
    return {
      source,
      template: body.map((r) => (r ?? []).slice(0, 16)).filter((r) => r.some((c) => normalizeText(c) !== "")),
      terms: body.map((r) => normalizeText(r?.[17])).filter(Boolean),
      raw: body.map((r) => (r ?? []).slice(19)).filter((r) => r.some((c) => normalizeText(c) !== "")),
    };
  }

  async saveRawPromo(input: RawPromo): Promise<void> {
    await this.rawPromoTab();
    await clearRange(this.master, RAW_PROMO_TAB, "A1:AZ");
    await writeRange(this.master, RAW_PROMO_TAB, "A1", [rawPromoHeader(input.source)]);
    const cell = (v: unknown) => (v == null ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === "number" || typeof v === "boolean" ? v : String(v).slice(0, 2000));
    if (input.template.length) await writeRange(this.master, RAW_PROMO_TAB, "A2", input.template.slice(0, 2000).map((r) => Array.from({ length: 16 }, (_, i) => cell(r[i]))));
    if (input.terms.length) await writeRange(this.master, RAW_PROMO_TAB, "R2", input.terms.slice(0, 200).map((t) => [cell(t)]));
    const raw = input.raw.slice(0, 3000).map((r) => r.slice(0, 26).map(cell));
    const width = Math.max(1, ...raw.map((r) => r.length));
    if (raw.length) await writeRange(this.master, RAW_PROMO_TAB, "T2", raw.map((r) => [...r, ...Array(width - r.length).fill("")]));
  }

  async audit(entry: Omit<AuditEntry, "ts">): Promise<void> {
    await this.ensureTabs();
    await appendRows(this.master, MASTER_TABS.audit.name, [[new Date().toISOString(), entry.nik, entry.action, entry.detail]]);
  }

  /**
   * History rows are positional (header order) — faster than objects. With a year or more stored
   * the tab holds 10k+ rows, and YTD / Compare ask for up to 12 months at once, so one read is
   * shared for a few seconds instead of reading the whole tab per month.
   */
  private historyRead: { at: number; rows: Promise<unknown[][]> } | null = null;
  private historyRows(): Promise<unknown[][]> {
    if (this.historyRead && Date.now() - this.historyRead.at < 10_000) return this.historyRead.rows;
    const rows = (async () => {
      try {
        return (await readTab(this.master, MASTER_TABS.history.name)).slice(1);
      } catch (e) {
        if (e instanceof SheetsError && e.status === 400) return []; // tab not created yet
        throw e;
      }
    })();
    this.historyRead = { at: Date.now(), rows };
    rows.catch(() => (this.historyRead = null));
    return rows;
  }

  async listHistory(): Promise<HistorySummary[]> {
    const m = new Map<string, HistorySummary>();
    for (const r of await this.historyRows()) {
      const month = normalizeText(r[0]);
      if (!/^\d{4}-\d{2}$/.test(month)) continue;
      const date = normalizeText(r[1]);
      const x = m.get(month) ?? { month, firstDate: date, lastDate: date, lines: 0, qty: 0, net: 0, source: normalizeText(r[11]), updatedAt: normalizeText(r[12]), updatedBy: normalizeText(r[13]) };
      if (date && (!x.firstDate || date < x.firstDate)) x.firstDate = date;
      if (date > x.lastDate) x.lastDate = date;
      x.lines++;
      x.qty += parseNumber(r[8]);
      x.net += parseNumber(r[10]);
      m.set(month, x);
    }
    return [...m.values()].sort((a, b) => b.month.localeCompare(a.month));
  }

  async getHistory(month: MonthKey): Promise<MerchLine[]> {
    return (await this.historyRows())
      .filter((r) => normalizeText(r[0]) === month)
      .map((r) => ({
        date: normalizeText(r[1]),
        brand: normalizeText(r[2]),
        division: normalizeText(r[3]),
        productGroup: normalizeText(r[4]),
        category: normalizeText(r[5]),
        article: normalizeText(r[6]),
        description: normalizeText(r[7]),
        qty: parseNumber(r[8]),
        discount: parseNumber(r[9]),
        net: parseNumber(r[10]),
      }))
      .filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.date));
  }

  async saveHistory(months: HistoryInput[], by: string): Promise<void> {
    if (!months.length) return;
    const now = new Date().toISOString();
    const replace = new Set(months.map((m) => m.month));
    this.historyRead = null; // read fresh before replacing months
    const keep = (await this.historyRows()).filter((r) => normalizeText(r[0]) && !replace.has(normalizeText(r[0])));
    const add = months.flatMap((m) => m.rows.map((x) => [m.month, x.date, x.brand, x.division, x.productGroup, x.category, x.article, x.description, x.qty, x.discount, x.net, m.source, now, by]));
    const out = [...keep, ...add].sort((a, b) => String(a[0]).localeCompare(String(b[0])) || String(a[1]).localeCompare(String(b[1])));
    try {
      await this.rewrite("history", out);
    } finally {
      this.historyRead = null;
    }
  }

  async logPriceChanges(lines: PriceChange[]): Promise<void> {
    if (!lines.length) return;
    const t = MASTER_TABS.priceHistory.name;
    const n = (v: number | null) => (v == null ? "" : v);
    const rows = lines.map((l) => [l.ts, l.kind, l.date, l.prevDate, l.brand, l.series, l.name, l.change, n(l.oldNormal), n(l.newNormal), n(l.oldPromo), n(l.newPromo), n(l.oldCredit), n(l.newCredit), l.oldStatus, l.newStatus, l.by]);
    try {
      await appendRows(this.master, t, rows);
    } catch (e) {
      if (!(e instanceof SheetsError) || e.status !== 400) throw e;
      this.ensured = null;
      await this.ensureTabs();
      await appendRows(this.master, t, rows);
    }
  }

  /** Newest `limit` lines only (column A counts the rows first) — the history only grows. */
  async listPriceChanges(limit: number): Promise<PriceChange[]> {
    const t = MASTER_TABS.priceHistory.name;
    let last: number;
    try {
      last = (await readTab(this.master, t, "A:A")).length;
    } catch (e) {
      if (e instanceof SheetsError && e.status === 400) return [];
      throw e;
    }
    if (last < 2) return [];
    const first = Math.max(2, last - limit + 1);
    const num = (v: unknown) => (v === "" || v == null ? null : parseNumber(v));
    return (await readTab(this.master, t, `A${first}:Q${last}`))
      .map((r) => ({
        ts: normalizeText(r[0]),
        kind: (normalizeText(r[1]) === "apple" ? "apple" : "android") as PriceChange["kind"],
        date: normalizeText(r[2]),
        prevDate: normalizeText(r[3]),
        brand: normalizeText(r[4]),
        series: normalizeText(r[5]),
        name: normalizeText(r[6]),
        change: normalizeText(r[7]) as PriceChangeType,
        oldNormal: num(r[8]),
        newNormal: num(r[9]),
        oldPromo: num(r[10]),
        newPromo: num(r[11]),
        oldCredit: num(r[12]),
        newCredit: num(r[13]),
        oldStatus: normalizeText(r[14]),
        newStatus: normalizeText(r[15]),
        by: normalizeText(r[16]),
      }))
      .filter((x) => x.ts && x.change)
      .reverse();
  }

  async logAccess(entries: AccessEntry[]): Promise<void> {
    if (!entries.length) return;
    const t = MASTER_TABS.access.name;
    const rows = entries.map((e) => [e.ts, e.nik, e.name, e.role, e.event, e.path, e.ip, e.location, e.device, e.deviceId]);
    try {
      await appendRows(this.master, t, rows);
    } catch (e) {
      // 400 = tab missing (first entry ever, or deleted by hand): create it, then retry once
      if (!(e instanceof SheetsError) || e.status !== 400) throw e;
      this.ensured = null;
      await this.ensureTabs();
      await appendRows(this.master, t, rows);
    }
  }

  /**
   * Reads only the newest `limit` rows: column A first (cheap) to find the last row, then that
   * block. The log only grows, so reading the whole tab would get slower every month.
   */
  async listAccess(limit: number): Promise<AccessEntry[]> {
    const t = MASTER_TABS.access.name;
    let last: number;
    try {
      last = (await readTab(this.master, t, "A:A")).length;
    } catch (e) {
      if (e instanceof SheetsError && e.status === 400) return []; // tab not created yet = nothing logged
      throw e;
    }
    if (last < 2) return [];
    const first = Math.max(2, last - limit + 1);
    const out: AccessEntry[] = [];
    for (const r of await readTab(this.master, t, `A${first}:J${last}`)) {
      const [ts, nik, name, role, event, path, ip, location, device, deviceId = ""] = r.map((c) => normalizeText(c));
      if (!ts || !ACCESS_EVENTS.includes(event as AccessEvent)) continue;
      out.push({ ts, nik, name, role: role === "admin" || role === "viewer" || role === "promotor" ? role : "", event: event as AccessEvent, path, ip, location, device, deviceId: /^[A-Z2-9]{8}$/.test(deviceId) ? deviceId : "" });
    }
    return out.sort((a, b) => b.ts.localeCompare(a.ts));
  }
}

function toRecord(r: Record<string, unknown>): AppRecord | null {
  const kind = normalizeText(r.kind) as RecordKind;
  const date = normalizeText(r.date);
  if (!kind || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  let data: AppRecord["data"] = {};
  try {
    data = JSON.parse(String(r.data || "{}"));
  } catch {}
  return { kind, date, key: normalizeText(r.key), data, updatedAt: normalizeText(r.updatedAt), updatedBy: normalizeText(r.updatedBy) };
}

/** Joins parts with `sep` in strings of at most ~45k characters (a Sheets cell holds 50k). */
function chunks(parts: string[], sep: string, max = 45_000): string[] {
  const out: string[] = [];
  let cur = "";
  for (const p of parts) {
    if (cur && cur.length + sep.length + p.length > max) {
      out.push(cur);
      cur = "";
    }
    cur = cur ? cur + sep + p : p;
  }
  if (cur) out.push(cur);
  return out;
}

function decodeHistory(byDate: Map<string, string[]>, names: string): SohHistory {
  const snapshots = [...byDate.entries()]
    .map(([date, parts]) => {
      const qty: Record<string, number> = {};
      for (const kv of parts.join(";").split(";")) {
        const i = kv.lastIndexOf("=");
        if (i > 0) qty[kv.slice(0, i)] = Number(kv.slice(i + 1)) || 0;
      }
      return { date, qty };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
  const n: SohHistory["names"] = {};
  for (const line of names.split("\n")) {
    const [a, category, description] = line.split("\t");
    if (a) n[a] = { category: category ?? "", description: description ?? "" };
  }
  return { snapshots, names: n };
}
