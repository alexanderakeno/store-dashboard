import { EmptyBlock, PageIntro, Panel, Stat, achColor } from "@/components/kit";
import { PageStatus } from "@/components/layout/PageStatus";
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
  const dec1 = (v: number) => v.toLocaleString("id-ID", { maximumFractionDigits: 1 });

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
        <div className="kpi-sheet-scroll">
          <table>
            <thead>
              <tr>
                <th className="c-rank" rowSpan={2}>Rank</th>
                <th className="c-name" rowSpan={2}>Nama Staff</th>
                <th colSpan={3} style={{ background: SHEET_COLOR.total }}>TOTAL</th>
                {GROUPS.map((g) => <th key={g} colSpan={3} style={{ background: SHEET_COLOR[g] }}>{GROUP_LABEL[g].toUpperCase()}</th>)}
              </tr>
              <tr className="sub">
                {[0, ...GROUPS].map((g) => [<th key={`${g}t`}>Target</th>, <th key={`${g}a`}>Pencapaian</th>, <th key={`${g}p`}>% Ach</th>])}
              </tr>
            </thead>
            <tbody>
              {sales.map((r, i) => (
                <tr key={r.name}>
                  <td className="c-rank n">{i + 1}</td>
                  <td className="c-name">{r.name}</td>
                  <td className="n">{full(r.target)}</td>
                  <td className="n">{full(r.actual)}</td>
                  <td className="n p">{pct0(r.ach)}</td>
                  {r.byGroup.map((c) => [<td key={`${c.g}t`} className="n">{full(c.target)}</td>, <td key={`${c.g}a`} className="n">{full(c.actual)}</td>, <td key={`${c.g}p`} className="n p">{pct0(c.ach)}</td>])}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td className="c-rank" />
                <td className="c-name">TOTAL STAFF</td>
                <td className="n">{full(salesFoot.target)}</td>
                <td className="n">{full(salesFoot.actual)}</td>
                <td className="n p">{pct0(ratio(salesFoot.actual, salesFoot.target))}</td>
                {salesFoot.byGroup.map((c) => [<td key={`${c.g}t`} className="n">{full(c.target)}</td>, <td key={`${c.g}a`} className="n">{full(c.actual)}</td>, <td key={`${c.g}p`} className="n p">{pct0(ratio(c.actual, c.target))}</td>])}
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="kpi-sheet-note">Ranking berdasarkan % achievement total · TG = time gone s/d {dateShort(p.asOf)}. Geser tabel ke samping untuk melihat semua kategori.</p>
      </section>

      <Panel title="Rank Poin Staff" desc={`Sistem poin toko: ${GROUPS.map((g) => `${GROUP_LABEL[g]} maks ${caps[g]}`).join(" · ")} (total ${maxPoin}). Apple/Android/ACC = pencapaian ÷ target harian; VAS = 1 poin per 10% ach.`}>
        <div className="sd-table-wrap">
          <table className="sd-table">
            <thead>
              <tr>
                <th>Rank</th>
                <th>Nama Staff</th>
                {GROUPS.map((g) => <th key={g} className="n">{GROUP_LABEL[g]} ({caps[g]})</th>)}
                <th className="n">Total Poin ({maxPoin})</th>
              </tr>
            </thead>
            <tbody>
              {poin.map((r, i) => (
                <tr key={r.name}>
                  <td className="n font-black">{i + 1}</td>
                  <td className="font-bold whitespace-nowrap">{r.name}</td>
                  {r.byGroup.map((v, k) => <td key={k} className="n" style={{ color: achColor((v / caps[GROUPS[k]]) * 100) }}>{dec1(v)}</td>)}
                  <td className="n font-black" style={{ color: achColor((r.total / maxPoin) * 100) }}>{dec1(r.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="2. KPI Service — CX, Google Review, New Member, Try On" desc="AR = jumlah ÷ total invoice staff (raw Sales Person). Skor = rata-rata 4 AR. Sumber jumlah: tab CX&GR Tracker.">
        <div className="sd-table-wrap">
          <table className="sd-table">
            <thead>
              <tr>
                <th rowSpan={2}>Rank</th>
                <th rowSpan={2}>Nama Staff</th>
                <th rowSpan={2} className="n">Total Invoice</th>
                {["CX", "Google Review", "New Member", "Try On"].map((h) => <th key={h} colSpan={2} className="text-center">{h}</th>)}
                <th rowSpan={2} className="n">Skor KPI</th>
                <th rowSpan={2} className="n">Kesalahan</th>
              </tr>
              <tr>
                {["cx", "gr", "nm", "to"].map((k) => [<th key={`${k}j`} className="n">Jumlah</th>, <th key={`${k}a`} className="n">AR</th>])}
              </tr>
            </thead>
            <tbody>
              {service.map((r, i) => (
                <tr key={r.name}>
                  <td className="n font-black">{i + 1}</td>
                  <td className="font-bold whitespace-nowrap">{r.name}</td>
                  <td className="n">{num(r.inv)}</td>
                  {[r.cx, r.gr, r.nm, r.tryOn].map((v, k) => [<td key={`${k}j`} className="n">{num(v)}</td>, <td key={`${k}a`} className="n">{pct(r.ars[k])}</td>])}
                  <td className="n font-bold">{pct(r.score)}</td>
                  <td className="n">{r.mistakes ? <span className="sd-badge rose">{r.mistakes}</span> : "0"}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td />
                <td>TOTAL</td>
                <td className="n">{num(sv("inv"))}</td>
                {(["cx", "gr", "nm", "tryOn"] as const).map((k) => [<td key={`${k}j`} className="n">{num(sv(k))}</td>, <td key={`${k}a`} className="n">{pct(ratio(sv(k), sv("inv")))}</td>])}
                <td className="n">{pct(service.reduce((a, r) => a + r.score, 0) / (service.length || 1))}</td>
                <td className="n">{num(notes.length)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        {!ex.nm && <p className="mt-3 text-xs text-slate-500">Blok New Member (judul &quot;NM&quot;) belum ada di tab CX&amp;GR Tracker bulan ini — New Member dihitung 0.</p>}
        {!ex.tryOn && <p className="mt-1 text-xs text-slate-500">Kolom &quot;Total Try On&quot; tidak ditemukan di tab CX&amp;GR Tracker bulan ini — Try On dihitung 0.</p>}
      </Panel>

      <Panel title="3. Catatan Kesalahan Staff" desc="Diisi manual di tab Monitoring Staff (Google Sheet).">
        {notes.length ? (
          <div className="sd-table-wrap">
            <table className="sd-table">
              <thead><tr><th>Tanggal</th><th>Nama Staff</th><th>Kategori</th><th>Detail</th><th>Tindakan / Coaching</th><th>Status</th></tr></thead>
              <tbody>
                {notes.map((n, i) => (
                  <tr key={i}>
                    <td className="whitespace-nowrap">{n.date ? dateShort(n.date) : "–"}</td>
                    <td className="font-bold whitespace-nowrap">{n.name}</td>
                    <td>{n.category}</td>
                    <td>{n.detail}</td>
                    <td>{n.action}</td>
                    <td><span className={`sd-badge ${/selesai/i.test(n.status) ? "green" : "amber"}`}>{n.status || "Open"}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-slate-500">Belum ada catatan kesalahan untuk {monthLabel(p.month)}.</p>
        )}
      </Panel>
    </div>
  );
}
