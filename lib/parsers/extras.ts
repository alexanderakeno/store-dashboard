import type { MonthKey, TrafficEntry } from "@/types/domain";
import { isSheetError } from "./controlSheet";
import type { AccFocusBoard, AccFocusCell, DashTarget, PromoBrand, StaffNote, Tracker, TrackerDay } from "@/types/extras";
import { normalizeText, parseDate, parseNumber } from "@/lib/domain/normalize";
import type { Grid } from "./controlSheet";

const t = (v: unknown) => normalizeText(v);
const low = (v: unknown) => t(v).toLowerCase();

/**
 * `CX&GR Tracker`: side-by-side blocks titled e.g. "CX" / "GR". Each block has a
 * header row `Date | Day | <staff…> | Total … | Total Invoice | AR` followed by one
 * row per date (M/D/YYYY). Reading stops at the first row without a date.
 */
export function parseTracker(grid: Grid, month: MonthKey, title: string): Tracker | null {
  const want = title.toLowerCase();
  for (let r = 0; r < Math.min(grid.length, 6); r++) {
    const row = grid[r] ?? [];
    for (let c = 0; c < row.length; c++) {
      if (low(row[c]) !== want) continue;
      // header "Date" in the same column band, a few rows below
      for (let hr = r + 1; hr < Math.min(grid.length, r + 6); hr++) {
        const hrow = grid[hr] ?? [];
        const dc = [c, c - 1, c + 1, c - 2, c + 2].find((k) => k >= 0 && low(hrow[k]) === "date");
        if (dc === undefined) continue;
        return readTracker(grid, hr, dc, month, title);
      }
    }
  }
  return null;
}

function readTracker(grid: Grid, hr: number, dc: number, month: MonthKey, title: string): Tracker {
  const head = grid[hr] ?? [];
  const staffCols: Array<{ col: number; name: string }> = [];
  let totalCol = -1;
  let invCol = -1;
  for (let k = dc + 2; k < head.length; k++) {
    const h = low(head[k]);
    if (!h) continue;
    if (h.startsWith("total") && h.includes("invoice")) { invCol = k; break; }
    if (h.startsWith("total")) { totalCol = k; continue; }
    if (h === "ar") break;
    if (totalCol < 0) staffCols.push({ col: k, name: t(head[k]) });
  }
  const days: TrackerDay[] = [];
  for (let r = hr + 1; r < grid.length; r++) {
    const row = grid[r] ?? [];
    const date = parseDate(row[dc], { slashOrder: "MDY" });
    if (!date) break;
    if (!date.startsWith(month)) continue;
    const byStaff: Record<string, number> = {};
    for (const s of staffCols) byStaff[s.name] = parseNumber(row[s.col]);
    const sum = Object.values(byStaff).reduce((a, b) => a + b, 0);
    days.push({ date, byStaff, total: totalCol >= 0 ? parseNumber(row[totalCol]) || sum : sum, invoices: invCol >= 0 ? parseNumber(row[invCol]) : null });
  }
  return { title, staff: staffCols.map((s) => s.name), days };
}

/**
 * Summary block of `CX&GR Tracker` with a header `Name | <label> | Total Invoice | AR`
 * (e.g. "Total Try On"). Returns value per staff name, stopping at "Total Store" / an empty name.
 */
export function parseTrackerSummary(grid: Grid, label: string): Record<string, number> | null {
  const want = label.toLowerCase();
  for (let r = 0; r < grid.length; r++) {
    const row = grid[r] ?? [];
    for (let c = 1; c < row.length; c++) {
      if (low(row[c]) !== want || low(row[c - 1]) !== "name") continue;
      const out: Record<string, number> = {};
      for (let k = r + 1; k < grid.length; k++) {
        const name = t(grid[k]?.[c - 1]);
        if (!name || /^total/i.test(name)) break;
        out[name] = parseNumber(grid[k]?.[c]);
      }
      return out;
    }
  }
  return null;
}

/**
 * Tab `Monitoring Staff`, section "Catatan Kesalahan Staff": header row
 * `No | Tanggal | Nama Staff | Kategori Kesalahan | Detail Kesalahan | Tindakan / Coaching | Status`
 * (merged cells allowed), one note per row. Empty rows are skipped.
 */
export function parseStaffNotes(grid: Grid): StaffNote[] | null {
  for (let r = 0; r < grid.length; r++) {
    const row = grid[r] ?? [];
    const col = (name: string) => row.findIndex((v) => low(v).startsWith(name));
    const cDate = col("tanggal"), cName = col("nama staff"), cCat = col("kategori kesalahan");
    if (cDate < 0 || cName < 0 || cCat < 0) continue;
    const cDet = col("detail"), cAct = col("tindakan"), cSt = col("status");
    const out: StaffNote[] = [];
    for (let k = r + 1; k < grid.length; k++) {
      const x = grid[k] ?? [];
      const name = t(x[cName]);
      if (!name) continue;
      out.push({
        date: parseDate(x[cDate], { slashOrder: "DMY" }),
        name,
        category: t(x[cCat]),
        detail: cDet >= 0 ? t(x[cDet]) : "",
        action: cAct >= 0 ? t(x[cAct]) : "",
        status: cSt >= 0 ? t(x[cSt]) : "",
      });
    }
    return out;
  }
  return null;
}

/**
 * `Rekap Promo`: brand names on one row, under each a `Promo | Keterangan` pair,
 * then free-form rows. A row with only a note continues the previous promo.
 */
export function parsePromo(grid: Grid): PromoBrand[] {
  const isHead = (row: number, c: number) => low(grid[row]?.[c]) === "promo" && low(grid[row]?.[c + 1]) === "keterangan";
  const out: PromoBrand[] = [];
  for (let r = 0; r < grid.length; r++) {
    const row = grid[r] ?? [];
    for (let c = 0; c < row.length - 1; c++) {
      if (!isHead(r, c)) continue;
      // brand title: nearest text above (hidden / blank rows in between are allowed)
      let brand = "";
      for (let up = r - 1; up >= Math.max(0, r - 4) && !brand; up--) brand = t(grid[up]?.[c]) || t(grid[up]?.[c + 1]);
      const items: PromoBrand["items"] = [];
      let blank = 0;
      for (let s = r + 1; s < grid.length; s++) {
        if (isHead(s, c)) break;
        // a brand-title row: a header follows within the next few rows
        if ([1, 2, 3, 4].some((k) => isHead(s + k, c)) && t(grid[s]?.[c]) && !t(grid[s]?.[c + 1])) break;
        const srow = grid[s] ?? [];
        const promo = t(srow[c]);
        const note = t(srow[c + 1]);
        if (!promo && !note) {
          if (++blank > 3) break;
          continue;
        }
        blank = 0;
        if (!promo && items.length) items[items.length - 1].note = [items[items.length - 1].note, note].filter(Boolean).join(" · ");
        else items.push({ promo: promo.replace(/^-\s*/, "") || note, note: promo.replace(/^-\s*/, "") ? note : "" });
      }
      out.push({ brand: brand || `Promo ${out.length + 1}`, items });
    }
  }
  return out.filter((b) => b.items.length);
}

const ID_MONTH_NAMES = ["januari", "februari", "maret", "april", "mei", "juni", "juli", "agustus", "september", "oktober", "november", "desember"];

/** `Traffic`: blocks `<Bulan> | Traffic | Invoice | CVR`, one row per day ("1 Oktober"). */
export function parseTrafficTab(grid: Grid, month: MonthKey): TrafficEntry[] {
  const name = ID_MONTH_NAMES[Number(month.slice(5, 7)) - 1];
  for (let r = 0; r < grid.length; r++) {
    const row = grid[r] ?? [];
    for (let c = 0; c < row.length - 1; c++) {
      if (low(row[c]) !== name || low(row[c + 1]) !== "traffic") continue;
      const out: TrafficEntry[] = [];
      for (let s = r + 1; s < grid.length; s++) {
        const label = t(grid[s]?.[c]);
        const m = label.match(/^(\d{1,2})\b/);
        if (!m) {
          if (out.length) break;
          continue;
        }
        const day = Number(m[1]);
        const traffic = parseNumber(grid[s]?.[c + 1]);
        if (day >= 1 && day <= 31 && traffic > 0) out.push({ date: `${month}-${String(day).padStart(2, "0")}`, traffic: Math.round(traffic) });
      }
      return out;
    }
  }
  return [];
}

/**
 * `Data - Akeno` → "LEADERBOARD ACC FOKUS" block (found by label, not position):
 * title row, then a row of supplier names (each spanning QTY | AMOUNT | INSENTIF), then
 * `RANK | SALES NAME | QTY | AMOUNT | INSENTIF …`, then one row per staff until `TOTAL`.
 * The last supplier column group is "TOTAL".
 */
export function parseAccFocus(grid: Grid): AccFocusBoard | null {
  let tr = -1;
  let tc = -1;
  for (let r = 0; r < grid.length && tr < 0; r++) {
    const c = (grid[r] ?? []).findIndex((v) => /leaderboard acc fokus/i.test(t(v)));
    if (c >= 0) [tr, tc] = [r, c];
  }
  if (tr < 0) return null;
  // header row with "SALES NAME" within the next few rows
  let hr = -1;
  let nameCol = -1;
  for (let r = tr + 1; r <= tr + 4 && r < grid.length; r++) {
    const c = (grid[r] ?? []).findIndex((v) => low(v) === "sales name");
    if (c >= 0) [hr, nameCol] = [r, c];
  }
  if (hr < 1) return null;
  const supRow = grid[hr - 1] ?? [];
  const groups: Array<{ name: string; col: number }> = [];
  for (let c = nameCol + 1; c < supRow.length; c++) if (t(supRow[c])) groups.push({ name: t(supRow[c]).replace(/\s+/g, " "), col: c });
  if (!groups.length) return null;
  const totalGroup = groups.find((g) => /^total$/i.test(g.name));
  const suppliers = groups.filter((g) => g !== totalGroup);
  const cell = (row: unknown[], col: number): AccFocusCell => ({ qty: parseNumber(row[col]), amount: parseNumber(row[col + 1]), fee: parseNumber(row[col + 2]) });
  const staff: AccFocusBoard["staff"] = [];
  for (let r = hr + 1; r < grid.length; r++) {
    const row = grid[r] ?? [];
    const rank = t(row[nameCol - 1]);
    const name = t(row[nameCol]);
    if (/^total/i.test(rank) || /^total/i.test(name)) break;
    if (isSheetError(name)) continue; // broken formula (#REF!, …) — not a staff
    if (!name) {
      if (!rank) break; // blank row = end of block
      continue; // numbered but empty slot
    }
    const bySupplier: Record<string, AccFocusCell> = {};
    for (const g of suppliers) {
      const x = cell(row, g.col);
      if (x.qty || x.amount || x.fee) bySupplier[g.name] = x;
    }
    const sum = Object.values(bySupplier).reduce((a, x) => ({ qty: a.qty + x.qty, amount: a.amount + x.amount, fee: a.fee + x.fee }), { qty: 0, amount: 0, fee: 0 });
    staff.push({ name, bySupplier, total: totalGroup ? cell(row, totalGroup.col) : sum });
  }
  return { title: t(grid[tr][tc]), suppliers: suppliers.map((g) => g.name), staff };
}

/**
 * `Dashboard`!B6:G17 → target table. Column B holds the names; the header row is the first row with
 * at least two labels to the right of the name column (row 7: Apple | Android | Accesories | VAS | Total —
 * the "Target" title above it has only one). Every following row with a name is a staff row until the
 * sheet's own "Total" row.
 */
export function parseDashTarget(grid: Grid): DashTarget | null {
  const hr = grid.findIndex((row) => (row ?? []).slice(1).filter((v) => t(v)).length >= 2);
  if (hr < 0) return null;
  const head = grid[hr] ?? [];
  let last = head.length - 1;
  while (last > 0 && !t(head[last])) last--;
  const cols = head.slice(1, last + 1).map((v) => t(v));
  if (!cols.length) return null;
  const rows: DashTarget["rows"] = [];
  let total: number[] | null = null;
  for (let r = hr + 1; r < grid.length; r++) {
    const row = grid[r] ?? [];
    const name = t(row[0]);
    if (!name || isSheetError(name)) continue;
    const values = cols.map((_, i) => parseNumber(row[i + 1]));
    if (/^total/i.test(name)) {
      total = values;
      break;
    }
    rows.push({ name, values });
  }
  return rows.length ? { cols, rows, total } : null;
}

/**
 * `PIC ACC`: one row per accessories brand with the staff in charge — header row with `Brand` and `PIC`.
 * Returns brand (upper case) → PIC name; null when the header is not found.
 */
export function parsePicAcc(grid: Grid): Record<string, string> | null {
  for (let r = 0; r < Math.min(grid.length, 15); r++) {
    const row = grid[r] ?? [];
    const bc = row.findIndex((v) => low(v) === "brand");
    const pc = row.findIndex((v) => low(v) === "pic");
    if (bc < 0 || pc < 0) continue;
    const out: Record<string, string> = {};
    for (let i = r + 1; i < grid.length; i++) {
      const b = t(grid[i]?.[bc]).replace(/\s+/g, " ").toUpperCase();
      const p = t(grid[i]?.[pc]).replace(/\s+/g, " ");
      if (b && p && !/^total/i.test(b)) out[b] = p.slice(0, 60);
    }
    return out;
  }
  return null;
}
