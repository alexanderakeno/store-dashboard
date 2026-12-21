import type { SohHistory } from "@/types/stockLedger";
import type { BusinessRules } from "@/config/business";
import type { ControlSheetData } from "@/lib/parsers/controlSheet";
import type { ISODate, MerchLine, MonthKey, StoreTarget, TrafficEntry } from "@/types/domain";
import type { MonthExtras } from "@/types/extras";
import type { SohSnapshot } from "@/types/soh";
import type { PriceItem, PriceKind, PriceList, QoalaTier } from "@/types/pricelist";
import type { AccPriceList } from "@/types/accPrice";
import type { StokanEvent, StokanItem, StokanSession } from "@/types/stokan";
import type { AccessEntry } from "@/types/access";
import type { PriceChange } from "@/lib/domain/priceHistory";
import type { SamsungPromo } from "@/types/samsungPromo";
import type { PwpPromo } from "@/types/pwpPromo";
import type { BankPromo, BankPromoLetter } from "@/types/bankPromo";
import type { DraPack, DraSnapshot } from "@/types/dra";

/** A monthly spreadsheet registered in the app (master sheet `APP_Months`). */
export interface MonthEntry {
  month: MonthKey;
  spreadsheetId: string;
  label: string;
  active: boolean;
  updatedAt: string;
  updatedBy: string;
}

export type Role = "admin" | "viewer" | "promotor";

/** Viewer accounts (master sheet `APP_Users`). Admin lives in env, never here. */
export interface AppUser {
  nik: string;
  name: string;
  role: Role;
  passwordHash: string;
  active: boolean;
}

export interface AuditEntry {
  ts: string;
  nik: string;
  action: string;
  detail: string;
}

export interface MonthRaw {
  control: ControlSheetData;
  target: StoreTarget | null;
  sourceTitle: string;
  errors: string[];
  /** Optional tabs (CX&GR Tracker, Rekap Promo, Traffic). */
  extras?: MonthExtras;
}

/** App inputs (BNPL, feedback, weekly reason, checklist…) stored in master sheet `APP_Records`. */
export type RecordKind = "bnpl" | "feedback" | "reason" | "checklist-spv" | "checklist-staff" | "report" | "so-pic" | "device-alias" | AgencyKind;
/** Markas AI agency (owner only): kept out of RECORD_KINDS so /api/records never serves or writes them. */
export type AgencyKind = "agency-content" | "agency-faq" | "agency-wa";
export const RECORD_KINDS: readonly RecordKind[] = ["bnpl", "feedback", "reason", "checklist-spv", "checklist-staff", "report", "so-pic", "device-alias"];

export interface AppRecord {
  kind: RecordKind;
  /** ISO date (or week start for weekly reason). */
  date: ISODate;
  key: string;
  data: Record<string, string | number | boolean>;
  updatedAt: string;
  updatedBy: string;
}

export interface SourceCheck {
  title: string;
  sheets: string[];
  hasSales: boolean;
  hasTarget: boolean;
}

/**
 * Everything the app reads or writes. One implementation per backend
 * (Google Sheets in production, in-memory fixture for local development).
 */
export interface DataSource {
  readonly kind: "sheets" | "fixture";
  listMonths(): Promise<MonthEntry[]>;
  saveMonth(entry: MonthEntry): Promise<void>;
  checkSource(spreadsheetId: string): Promise<SourceCheck>;
  loadMonth(entry: MonthEntry): Promise<MonthRaw>;

  getRuleOverrides(): Promise<Partial<BusinessRules>>;
  saveRuleOverrides(overrides: Partial<BusinessRules>): Promise<void>;

  getTraffic(month: MonthKey): Promise<TrafficEntry[]>;
  saveTraffic(month: MonthKey, entries: TrafficEntry[], by: string): Promise<void>;

  listUsers(): Promise<AppUser[]>;
  saveUser(user: AppUser): Promise<void>;

  audit(entry: Omit<AuditEntry, "ts">): Promise<void>;

  /** Months of last-year Merchandise Report imported in the app (Data Upload → Import Data Penjualan). */
  listHistory(): Promise<HistorySummary[]>;
  /** MR lines of one imported month (empty when not imported). */
  getHistory(month: MonthKey): Promise<MerchLine[]>;
  /** Replaces the stored MR lines of each given month, in one write. */
  saveHistory(months: HistoryInput[], by: string): Promise<void>;

  /** Appends the changes found by a price list import (master sheet `APP_PriceHistory`). */
  logPriceChanges(lines: PriceChange[]): Promise<void>;
  /** The most recent price history lines (at most `limit`), newest first. */
  listPriceChanges(limit: number): Promise<PriceChange[]>;

  /** Appends login / logout / page-view rows to the access log. */
  logAccess(entries: AccessEntry[]): Promise<void>;
  /** The most recent access-log rows (at most `limit`), newest first. */
  listAccess(limit: number): Promise<AccessEntry[]>;

  /** Records of one kind whose date starts with `prefix` (e.g. a month `2026-10`). */
  listRecords(kind: RecordKind, prefix: string): Promise<AppRecord[]>;
  /** Replace all records of `kind` on `date` with `rows`. */
  saveRecords(kind: RecordKind, date: ISODate, rows: Array<Pick<AppRecord, "key" | "data">>, by: string): Promise<void>;

  /** Latest imported DRA (network stock & sales per store, weekly file; null = never imported). */
  getDra(): Promise<DraSnapshot | null>;
  /** Replaces the stored DRA. */
  saveDra(pack: DraPack, by: string): Promise<void>;

  /** Latest imported stock on hand (null = never imported). */
  getSoh(): Promise<SohSnapshot | null>;
  /** Replaces the stored SOH with `snap`. */
  saveSoh(snap: Omit<SohSnapshot, "updatedAt" | "updatedBy">, by: string): Promise<void>;

  /** Latest imported price list (null = never imported). */
  getPriceList(): Promise<PriceList | null>;
  /**
   * Replaces the rows of `kinds` (Apple and Android are imported from separate PDFs, so one
   * import never wipes the other). `qoala` replaces the Qoala tiers when non-empty.
   */
  savePriceList(input: PriceListInput, by: string): Promise<void>;

  /** Stokan sessions, newest first. */
  listStokan(): Promise<StokanSession[]>;
  /** Inserts / replaces a session (by id). */
  saveStokan(session: StokanSession): Promise<void>;
  getStokanItems(sessionId: string): Promise<StokanItem[]>;
  /** Replaces the items of a session (older sessions beyond the kept history are dropped). */
  saveStokanItems(sessionId: string, items: StokanItem[]): Promise<void>;
  getStokanLog(sessionId: string): Promise<StokanEvent[]>;
  /** Appends counting events (several phones at once). */
  appendStokanLog(sessionId: string, events: StokanEvent[]): Promise<void>;
  /** Drops the events of sessions other than `keep`. */
  pruneStokanLog(keep: string[]): Promise<void>;

  /** Latest imported accessories price list (null = never imported). */
  getAccPriceList(): Promise<AccPriceList | null>;
  /** Replaces the stored accessories price list. */
  saveAccPriceList(list: Omit<AccPriceList, "updatedAt" | "updatedBy">, by: string): Promise<void>;

  /** Latest imported Samsung promo workbook (null = never imported). */
  getSamsungPromo(): Promise<SamsungPromo | null>;
  /** Replaces the stored Samsung promo. */
  saveSamsungPromo(promo: Omit<SamsungPromo, "updatedAt" | "updatedBy">, by: string): Promise<void>;
  /** Stock per article of every SOH import (one snapshot per date) — the source of the Stock Ledger. */
  getSohHistory(): Promise<SohHistory>;
  /** Stores (or replaces) the snapshot of one date; the oldest dates beyond `keep` are dropped. */
  saveSohHistory(date: string, items: Array<{ article: string; category: string; description: string; qty: number }>, keep: number): Promise<void>;
  /** What the AI read per promo picture (key = hash of the picture), shared by every device. */
  getAiCache(keys: string[]): Promise<Record<string, unknown>>;
  /** Adds / replaces AI results; only the newest few hundred are kept. */
  putAiCache(entries: Record<string, unknown>): Promise<void>;

  /** Latest imported PWP promo workbook, all brands (null = never imported). */
  getPwpPromo(): Promise<PwpPromo | null>;
  /** Replaces the stored PWP promo. */
  savePwpPromo(promo: Omit<PwpPromo, "updatedAt" | "updatedBy">, by: string): Promise<void>;

  /** Imported bank / BNPL program letters (empty list = none). */
  getBankPromo(): Promise<BankPromo>;
  /** Replaces all stored program letters. */
  saveBankPromo(letters: BankPromoLetter[]): Promise<void>;

  /** Master tab "Raw Promo": the last uploaded program letter (raw cells) + its promo in the template layout. */
  getRawPromo(): Promise<RawPromo>;
  /** Clears the tab, then writes the new raw file and template rows. */
  saveRawPromo(input: RawPromo): Promise<void>;
}

export interface RawPromo {
  /** File name of the upload. */
  source: string;
  /** Template rows (no header), columns = TEMPLATE_HEADER. */
  template: unknown[][];
  terms: string[];
  /** Raw cells of the uploaded file (per sheet: a "### name" row then its rows). */
  raw: unknown[][];
}

export interface HistoryInput {
  month: MonthKey;
  rows: MerchLine[];
  source: string;
}

export interface HistorySummary {
  month: MonthKey;
  /** First / last sales date stored for the month (a file may stop mid-month). */
  firstDate: string;
  lastDate: string;
  lines: number;
  qty: number;
  net: number;
  source: string;
  updatedAt: string;
  updatedBy: string;
}

export interface PriceListInput {
  kinds: PriceKind[];
  date: string | null;
  source: string;
  items: PriceItem[];
  qoala: QoalaTier[];
}

export type { ISODate };
