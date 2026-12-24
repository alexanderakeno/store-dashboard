import { EmptyBlock, PageIntro, Stat } from "@/components/kit";
import { PageStatus } from "@/components/layout/PageStatus";
import { SheetTabs } from "@/components/modules/SheetTabs";
import { linesIn, staffStats, timeGonePct } from "@/lib/domain/extra";
import { point } from "@/lib/domain/kpi";
import { nameKey } from "@/lib/domain/normalize";
import { monthStart } from "@/lib/domain/period";
import { dateShort, monthLabel, num, pct, rpc } from "@/lib/format";
import { loadPage, type SearchParams } from "@/lib/page";
import { GROUPS, type Group } from "@/types/domain";
import type { Tracker } from "@/types/extras";

const GROUP_LABEL: Record<Group, string> = { Apple: "Apple", Android: "Android", ACC: "Accessories", VAS: "VAS" };

/** Tracker staff columns use short names (Adi, Vina, Sulai…): match them to the full sales-person name. */
function shortMatch(full: string, short: string): boolean {
  const f = nameKey(full);
  const s = nameKey(short);
  return !!s && (f === s || f.split(" ").some((w) => w === s) || f.includes(s));
}

function trackerTotal(t: Tracker | null | undefined, full: string, asOf: string): number {
  if (!t) return 0;
  const col = t.staff.find((s) => shortMatch(full, s));
  if (!col) return 0;
  return t.days.filter((d) => d.date <= asOf).reduce((a, d) => a + (d.byStaff[col] ?? 0), 0);
}

function recordTotal(r: Record<string, number> | null | undefined, full: string): number {
  if (!r) return 0;
  const k = Object.keys(r).find((s) => shortMatch(full, s));
  return k ? r[k] ?? 0 : 0;
}

const ratio = (a: number, b: number) => (b ? (a / b) * 100 : null);

/** Header colours of the "Monitoring Staff" sheet table. */
const SHEET_COLOR: Record<Group | "total", string> = { total: "#1f3864", Apple: "#3a3a3a", Android: "#4e8a3a", ACC: "#b8860b", VAS: "#7b3fa0" };
/** Full rupiah like the sheet: 1.317.984.000 */
const full = (v: number) => Math.round(v).toLocaleString("id-ID");

/** Whole percent like the sheet: 44% */
const SERVICE_HEAD = [
  { key: "cx", label: "CX", short: "CX", color: "#3d78c4" },
  { key: "gr", label: "GOOGLE REVIEW", short: "Review", color: "#4e8a3a" },
  { key: "nm", label: "NEW MEMBER", short: "Member", color: "#7b3fa0" },
  { key: "to", label: "TRY ON", short: "Try On", color: "#c55a11" },
];
/** Phone tabs: table 1 shows one category, table 2 one KPI (+ Skor). */
const SALES_TABS = [
  { key: "total", label: "Total", color: SHEET_COLOR.total },
  ...GROUPS.map((g) => ({ key: g, label: g === "ACC" ? "ACC" : GROUP_LABEL[g], color: SHEET_COLOR[g] })),
];
const SERVICE_TABS = [...SERVICE_HEAD.map((h) => ({ key: h.key, label: h.short, color: h.color })), { key: "etc", label: "Invoice", color: SHEET_COLOR.total }];
/** 2026-12-09 → 09/12/2026 like the sheet */
const dmy = (iso: string) => iso.split("-").reverse().join("/");
const pct0 = (v: number | null) => (v == null ? "–" : `${Math.round(v)}%`);

export default async function KpiStaffPage({ searchParams }: { searchParams: SearchParams }) {
  const p = await loadPage(searchParams);
  if (p.state !== "ok") return <PageStatus title="KPI Staff" p={p} />;
  const s = p.snap;
  const ls = linesIn(s, monthStart(p.month), p.asOf);
  const stats = staffStats(ls, s.target, 100);
  const targetOf = (name: string) => s.target?.staff.find((x) => nameKey(x.name) === nameKey(name));

  // 1. Sales vs target per category — ranked by total achievement
  const sales = stats
    .map((st) => {
      const t = targetOf(st.name);
      const byGroup = GROUPS.map((g) => {
        const target = t?.byGroup[g] ?? 0;
        const actual = st.totals.byGroup[g] ?? 0;
        return { g, target, actual, ach: ratio(actual, target) };
      });
      const target = t?.total ?? st.target;
      const actual = st.totals.sales;
      return { name: st.name, target, actual, ach: ratio(actual, target), byGroup, invoices: st.totals.invoices };
    })
    .filter((r) => r.target > 0)
    .sort((a, b) => (b.ach ?? -1) - (a.ach ?? -1));
  const salesFoot = {
    target: sales.reduce((a, r) => a + r.target, 0),
    actual: sales.reduce((a, r) => a + r.actual, 0),
    byGroup: GROUPS.map((g, i) => ({ g, target: sales.reduce((a, r) => a + r.byGroup[i].target, 0), actual: sales.reduce((a, r) => a + r.byGroup[i].actual, 0) })),
  };

  // 1b. Rank poin — same point system as the store (Apple/Android/ACC max 30, VAS 1 pt per 10% max 10)
  const caps = s.rules.pointCaps;
  const maxPoin = GROUPS.reduce((a, g) => a + caps[g], 0);
  const poin = sales
    .map((r) => {
      const byGroup = r.byGroup.map((c) => point(c.actual, c.target, p.month, caps[c.g], s.rules.pointStepPct?.[c.g]));
      return { name: r.name, byGroup, total: byGroup.reduce((a, b) => a + b, 0) };
    })
    .sort((a, b) => b.total - a.total);
  /** One decimal always, like the sheet: 4,0 · 12,7 */
  const dec1f = (v: number) => v.toLocaleString("id-ID", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  // 2. Service KPI — invoices from the raw Sales Person data, counts from CX&GR Tracker
  const ex = s.extras;
  const notes = (ex.staffNotes ?? []).filter((n) => !n.date || n.date.startsWith(p.month));
  const service = sales
    .map((r) => {
      const inv = r.invoices;
      const cx = trackerTotal(ex.cx, r.name, p.asOf);
      const tryOn = recordTotal(ex.tryOn, r.name);
      const gr = trackerTotal(ex.gr, r.name, p.asOf);
      const nm = trackerTotal(ex.nm, r.name, p.asOf);
      const ars = [ratio(cx, inv), ratio(gr, inv), ratio(nm, inv), ratio(tryOn, inv)].map((x) => x ?? 0);
      return { name: r.name, inv, cx, tryOn, gr, nm, ars, score: ars.reduce((a, b) => a + b, 0) / 4, mistakes: notes.filter((n) => shortMatch(r.name, n.name) || shortMatch(n.name, r.name)).length };
    })
    .sort((a, b) => b.score - a.score);
  const sv = (k: "inv" | "cx" | "tryOn" | "gr" | "nm") => service.reduce((a, r) => a + r[k], 0);
  const svTotals = (["cx", "gr", "nm", "tryOn"] as const).map((k) => ({ k, v: sv(k), ar: ratio(sv(k), sv("inv")) }));
  const best = service[0];
  const top = sales[0];

  if (!sales.length)
    return (
      <div className="sd-content">
        <PageIntro title="KPI Staff" desc={`Pencapaian & KPI service per staff · ${monthLabel(p.month)}`} />
        <EmptyBlock title="Belum ada data staff">Data penjualan / target staff bulan {monthLabel(p.month)} belum tersedia.</EmptyBlock>
      </div>
    );

  const tg = timeGonePct(p.month, p.asOf);

  return (
    <div className="sd-content">
      <PageIntro
        title="KPI Staff"
        desc={`Ranking pencapaian sales vs target per kategori dan KPI service (CX, Google Review, New Member, Try On) · ${monthLabel(p.month)} s/d ${dateShort(p.asOf)}. Invoice dihitung dari raw Sales Person.`}
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Ach Total Staff" value={pct(ratio(salesFoot.actual, salesFoot.target))} tone="blue" sub={`${rpc(salesFoot.actual)} / ${rpc(salesFoot.target)}`} />
        <Stat label="Top Sales" value={top?.name ?? "–"} tone="green" sub={top ? `Ach ${pct(top.ach)}` : undefined} />
        <Stat label="Top KPI Service" value={best?.name ?? "–"} tone="violet" sub={best ? `Skor ${pct(best.score)}` : undefined} />
        <Stat label="Catatan Kesalahan" value={num(notes.length)} tone="amber" sub={`bulan ${monthLabel(p.month)}`} />
      </div>

      <section className="kpi-sheet" aria-label="1. Pencapaian Sales vs Target per Kategori">
        <div className="kpi-sheet-bar">
          <span>1. PENCAPAIAN SALES vs TARGET PER KATEGORI</span>
          <span className="kpi-sheet-tg">TG {Math.round(tg)}%</span>
        </div>
        <SheetTabs tabs={SALES_TABS}>
        <div className="kpi-sheet-scroll">
          <table className="s1">
            <thead>
              <tr>
                <th className="c-rank" rowSpan={2}>Rank</th>
                <th className="c-name" rowSpan={2}>Nama Staff</th>
                <th colSpan={3} data-g="total" style={{ background: SHEET_COLOR.total }}>TOTAL</th>
                {GROUPS.map((g) => <th key={g} colSpan={3} data-g={g} style={{ background: SHEET_COLOR[g] }}>{GROUP_LABEL[g].toUpperCase()}</th>)}
              </tr>
              <tr className="sub">
                {(["total", ...GROUPS] as const).map((g) => [<th key={`${g}t`} data-g={g}>Target</th>, <th key={`${g}a`} data-g={g}>Pencapaian</th>, <th key={`${g}p`} data-g={g}>% Ach</th>])}
              </tr>
            </thead>
            <tbody>
              {sales.map((r, i) => (
                <tr key={r.name}>
                  <td className="c-rank n">{i + 1}</td>
                  <td className="c-name">{r.name}</td>
                  <td className="n" data-g="total">{full(r.target)}</td>
                  <td className="n" data-g="total">{full(r.actual)}</td>
                  <td className="n p" data-g="total">{pct0(r.ach)}</td>
                  {r.byGroup.map((c) => [<td key={`${c.g}t`} className="n" data-g={c.g}>{full(c.target)}</td>, <td key={`${c.g}a`} className="n" data-g={c.g}>{full(c.actual)}</td>, <td key={`${c.g}p`} className="n p" data-g={c.g}>{pct0(c.ach)}</td>])}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td className="c-rank" />
                <td className="c-name">TOTAL STAFF</td>
                <td className="n" data-g="total">{full(salesFoot.target)}</td>
                <td className="n" data-g="total">{full(salesFoot.actual)}</td>
                <td className="n p" data-g="total">{pct0(ratio(salesFoot.actual, salesFoot.target))}</td>
                {salesFoot.byGroup.map((c) => [<td key={`${c.g}t`} className="n" data-g={c.g}>{full(c.target)}</td>, <td key={`${c.g}a`} className="n" data-g={c.g}>{full(c.actual)}</td>, <td key={`${c.g}p`} className="n p" data-g={c.g}>{pct0(ratio(c.actual, c.target))}</td>])}
              </tr>
            </tfoot>
          </table>
          {/* desktop too narrow for 17 columns: Target above Pencapaian in one cell, full numbers */}
          <table className="s1c">
            <thead>
              <tr>
                <th className="c-rank" rowSpan={2}>Rank</th>
                <th className="c-name" rowSpan={2}>Nama Staff</th>
                <th colSpan={2} style={{ background: SHEET_COLOR.total }}>TOTAL</th>
                {GROUPS.map((g) => <th key={g} colSpan={2} style={{ background: SHEET_COLOR[g] }}>{GROUP_LABEL[g].toUpperCase()}</th>)}
              </tr>
              <tr className="sub">
                {(["total", ...GROUPS] as const).map((g) => [<th key={`${g}v`}><span className="tg">Target</span><br />Pencapaian</th>, <th key={`${g}p`}>% Ach</th>])}
              </tr>
            </thead>
            <tbody>
              {sales.map((r, i) => (
                <tr key={r.name}>
                  <td className="c-rank n">{i + 1}</td>
                  <td className="c-name">{r.name}</td>
                  {[{ target: r.target, actual: r.actual, ach: r.ach, g: "total" }, ...r.byGroup].map((c) => [
                    <td key={`${c.g}v`} className="n"><span className="tg">{full(c.target)}</span><br />{full(c.actual)}</td>,
                    <td key={`${c.g}p`} className="n p">{pct0(c.ach)}</td>,
                  ])}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td className="c-rank" />
                <td className="c-name">TOTAL STAFF</td>
                {[{ target: salesFoot.target, actual: salesFoot.actual, g: "total" }, ...salesFoot.byGroup].map((c) => [
                  <td key={`${c.g}v`} className="n"><span className="tg">{full(c.target)}</span><br />{full(c.actual)}</td>,
                  <td key={`${c.g}p`} className="n p">{pct0(ratio(c.actual, c.target))}</td>,
                ])}
              </tr>
            </tfoot>
          </table>
        </div>
        </SheetTabs>
        <p className="kpi-sheet-note">Ranking berdasarkan % achievement total · TG = time gone s/d {dateShort(p.asOf)}. Di HP, pilih kategori dengan tombol di atas tabel.</p>
      </section>

      <section className="kpi-sheet" aria-label="Rank Poin Staff">
        <div className="kpi-sheet-bar">
          <span>RANK POIN STAFF</span>
        </div>
        <div className="kpi-sheet-sub">
          Sistem poin toko: {GROUPS.map((g) => `${GROUP_LABEL[g]} maks ${caps[g]}`).join(" · ")} (pencapaian ÷ target harian; VAS 1 poin per 10% ach) · Total maks {maxPoin}
        </div>
        <div className="kpi-sheet-scroll">
          <table>
            <thead>
              <tr className="sub">
                <th className="c-rank">Rank</th>
                <th className="c-name">Nama Staff</th>
                {GROUPS.map((g) => <th key={g}>{g === "ACC" ? <><span className="lg">Accessories</span><span className="sm">ACC</span></> : GROUP_LABEL[g]} ({caps[g]})</th>)}
                <th>Total <span className="lg">Poin </span>({maxPoin})</th>
              </tr>
            </thead>
            <tbody>
              {poin.map((r, i) => (
                <tr key={r.name}>
                  <td className="c-rank n">{i + 1}</td>
                  <td className="c-name">{r.name}</td>
                  {r.byGroup.map((v, k) => <td key={k} className="n">{dec1f(v)}</td>)}
                  <td className="n p">{dec1f(r.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="kpi-sheet" aria-label="2. KPI Service">
        <div className="kpi-sheet-bar">
          <span>2. KPI SERVICE — CX, GOOGLE REVIEW, NEW MEMBER, TRY ON <span className="kpi-sheet-light">(ranking berdasarkan Skor = rata-rata AR 4 KPI)</span></span>
        </div>
        <SheetTabs tabs={SERVICE_TABS}>
        <div className="kpi-sheet-scroll">
          <table>
            <thead>
              <tr>
                <th className="c-rank" rowSpan={2}>Rank</th>
                <th className="c-name" rowSpan={2}>Nama Staff</th>
                <th rowSpan={2} data-g="etc" style={{ background: SHEET_COLOR.total }}>Total Invoice</th>
                {SERVICE_HEAD.map((h) => <th key={h.label} colSpan={2} data-g={h.key} style={{ background: h.color }}>{h.label}</th>)}
                <th rowSpan={2} style={{ background: SHEET_COLOR.total }}>Skor KPI</th>
                <th rowSpan={2} data-g="etc" style={{ background: SHEET_COLOR.total }}>Jumlah Kesalahan</th>
              </tr>
              <tr className="sub">
                {SERVICE_HEAD.map((h) => [<th key={`${h.label}j`} data-g={h.key}>Jumlah</th>, <th key={`${h.label}a`} data-g={h.key}>AR</th>])}
              </tr>
            </thead>
            <tbody>
              {service.map((r, i) => (
                <tr key={r.name}>
                  <td className="c-rank n">{i + 1}</td>
                  <td className="c-name">{r.name}</td>
                  <td className="n" data-g="etc">{num(r.inv)}</td>
                  {[r.cx, r.gr, r.nm, r.tryOn].map((v, k) => [<td key={`${k}j`} className="n" data-g={SERVICE_HEAD[k].key}>{num(v)}</td>, <td key={`${k}a`} className="n" data-g={SERVICE_HEAD[k].key}>{pct0(r.ars[k])}</td>])}
                  <td className="n p">{pct0(r.score)}</td>
                  <td className="n" data-g="etc">{num(r.mistakes)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td className="c-rank" />
                <td className="c-name">TOTAL TOKO</td>
                <td className="n" data-g="etc">{num(sv("inv"))}</td>
                {svTotals.map((c, k) => [<td key={`${c.k}j`} className="n" data-g={SERVICE_HEAD[k].key}>{num(c.v)}</td>, <td key={`${c.k}a`} className="n" data-g={SERVICE_HEAD[k].key}>{pct0(c.ar)}</td>])}
                <td className="n p">{pct0(svTotals.reduce((a, c) => a + (c.ar ?? 0), 0) / 4)}</td>
                <td className="n" data-g="etc">{num(notes.length)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        </SheetTabs>
        <p className="kpi-sheet-note">
          AR = jumlah ÷ total invoice staff (raw Sales Person). Sumber jumlah: tab CX&amp;GR Tracker.
          {!ex.nm && <> Blok New Member (judul &quot;NM&quot;) belum ada di tab CX&amp;GR Tracker — New Member dihitung 0.</>}
          {!ex.tryOn && <> Kolom &quot;Total Try On&quot; belum ada di tab CX&amp;GR Tracker — Try On dihitung 0.</>}
        </p>
      </section>

      <section className="kpi-sheet" aria-label="3. Catatan Kesalahan Staff">
        <div className="kpi-sheet-bar">
          <span>3. CATATAN KESALAHAN STAFF</span>
        </div>
        {notes.length ? (
          <div className="kpi-sheet-scroll">
            <table className="kpi-notes">
              <thead>
                <tr className="sub">
                  <th className="c-rank">No</th>
                  <th>Tanggal</th>
                  <th>Nama Staff</th>
                  <th>Kategori Kesalahan</th>
                  <th>Detail Kesalahan</th>
                  <th>Tindakan / Coaching</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {notes.map((n, i) => (
                  <tr key={i}>
                    <td className="c-rank n">{i + 1}</td>
                    <td className="n">{n.date ? dmy(n.date) : "–"}</td>
                    <td className="nm">{n.name}</td>
                    <td>{n.category}</td>
                    <td className="wrap">{n.detail}</td>
                    <td className="wrap">{n.action}</td>
                    <td>{n.status || "Open"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="kpi-sheet-note">Belum ada catatan kesalahan untuk {monthLabel(p.month)}.</p>
        )}
        <p className="kpi-sheet-note">Diisi manual di tab Monitoring Staff (Google Sheet).</p>
      </section>
    </div>
  );
}
