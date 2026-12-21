import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { EmptyBlock, PageIntro, Panel, Stat } from "@/components/kit";
import { LedgerExcel } from "@/components/modules/LedgerExcel";
import { appConfig } from "@/config/app";
import { requireSession } from "@/lib/auth/session";
import { addDays, todayIn } from "@/lib/domain/period";
import { COL_LABEL, KIND_LABEL, categoryOf, filterRows, movements, outNotSales, perArticle, summarize, type MoveKind, type Movement } from "@/lib/domain/stockLedger";
import { dmy, num } from "@/lib/format";
import { getMonthLines } from "@/lib/services/dashboard";
import { getSoh } from "@/lib/soh";
import { getStockLedger } from "@/lib/stockLedger";

type SP = Promise<Record<string, string | string[] | undefined>>;

const TONE: Record<MoveKind, string> = { sales: "red", terima: "green", transfer: "amber", retur: "violet", take: "blue", lain: "slate" };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ROW_LIMIT = 300;
const sign = (n: number) => (n > 0 ? `+${num(n)}` : n < 0 ? `−${num(-n)}` : "0");
const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

export default async function StockLedgerPage({ searchParams }: { searchParams: SP }) {
  await requireSession();
  const raw = await searchParams;
  const q: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) if (typeof v === "string") q[k] = v.trim();
  const code = appConfig().storeCode || "STORE";
  const ledger = await getStockLedger().catch(() => null);
  const intro = (desc: string) => <PageIntro eyebrow={code} title="Stock Ledger" desc={desc} actions={<Link href="/soh" prefetch={false} className="sd-btn">SOH</Link>} />;
  if (!ledger) {
    return (
      <div className="sd-content">
        {intro("Keluar–masuk barang per artikel: sales, barang datang, transfer, retur, stock take.")}
        <Panel>
          <EmptyBlock title="Stock Ledger">
            Belum ada data. Upload PDF Stock Ledger Report di <Link href="/upload#stock-ledger" className="font-bold underline">Data Upload → Import Stock Ledger</Link>.
          </EmptyBlock>
        </Panel>
      </div>
    );
  }

  // period: default the last 30 days of the data
  const to = DATE.test(q.to ?? "") ? q.to : ledger.to ?? todayIn(appConfig().timeZone);
  const from = DATE.test(q.from ?? "") ? q.from : addDays(to, -29) < (ledger.from ?? to) ? ledger.from ?? to : addDays(to, -29);
  const kind = (Object.keys(KIND_LABEL) as MoveKind[]).includes(q.t as MoveKind) ? (q.t as MoveKind) : null;
  const onlyOut = q.x === "1";

  const soh = await getSoh().catch(() => null);
  const sohCat = new Map((soh?.items ?? []).map((x) => [x.article, x.category]));
  const cats = [...new Set(ledger.rows.map((r) => categoryOf(r.article, sohCat)))].sort();
  const cat = cats.includes(q.c ?? "") ? q.c : "";
  const catArts = cat ? new Set(ledger.rows.filter((r) => categoryOf(r.article, sohCat) === cat).map((r) => r.article)) : null;

  const rows = filterRows(ledger.rows, { from, to, q: q.q, articles: catArts });
  const sum = summarize(rows);
  const all = movements(rows);
  const moves = all.filter((m) => (!kind || m.kind === kind) && (!onlyOut || outNotSales(m)));
  const arts = perArticle(rows);
  const single = arts.length === 1 ? arts[0] : null;

  // sales lines of the months in the period → staff · invoice per (date, article)
  const months = [...new Set([from.slice(0, 7), to.slice(0, 7)])];
  const sales = new Map<string, string[]>();
  if (moves.some((m) => m.col === "sales")) {
    for (const m of months) {
      const ml = await getMonthLines(m).catch(() => null);
      for (const l of ml?.lines ?? []) {
        if (l.date < from || l.date > to) continue;
        const k = `${l.date}|${l.article.toUpperCase()}`;
        const v = `${l.staffName.split(" ")[0]} · INV ${l.invoice}`;
        const cur = sales.get(k) ?? [];
        if (!cur.includes(v)) cur.push(v);
        sales.set(k, cur);
      }
    }
  }
  const note = (m: Movement) => (m.col === "sales" ? (sales.get(`${m.date}|${m.article}`) ?? []).join(", ") : outNotSales(m) ? "keluar bukan sales" : "");

  const link = (over: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const base: Record<string, string | null> = { from, to, q: q.q || null, c: cat || null, t: kind, x: onlyOut ? "1" : null, ...over };
    for (const [k, v] of Object.entries(base)) if (v) p.set(k, v);
    return `/stock-ledger?${p}`;
  };
  const excel = moves.slice(0, 20_000).map((m) => [dmy(m.date), m.article, m.name, categoryOf(m.article, sohCat), COL_LABEL[m.col], note(m), m.qty, m.after]);

  return (
    <div className="sd-content">
      {intro(`Keluar–masuk barang dari Stock Ledger Report · data ${ledger.from ? dmy(ledger.from) : "?"} – ${ledger.to ? dmy(ledger.to) : "?"} · ${num(ledger.rows.length)} baris.`)}

      <Panel>
        <form method="get" action="/stock-ledger" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr_1fr_auto]">
          <label className="block sm:col-span-2 lg:col-span-1">
            <span className="mb-1 block text-[11px] font-black tracking-[.08em] text-slate-500 uppercase">Cari artikel / nama</span>
            <input name="q" defaultValue={q.q ?? ""} placeholder="mis. APPMJXR4ID/A atau iPhone 18" className="sd-input w-full" />
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px] font-black tracking-[.08em] text-slate-500 uppercase">Dari</span>
            <input type="date" name="from" defaultValue={from} min={ledger.from ?? undefined} max={ledger.to ?? undefined} className="sd-input w-full" />
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px] font-black tracking-[.08em] text-slate-500 uppercase">Sampai</span>
            <input type="date" name="to" defaultValue={to} min={ledger.from ?? undefined} max={ledger.to ?? undefined} className="sd-input w-full" />
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px] font-black tracking-[.08em] text-slate-500 uppercase">Kategori</span>
            <select name="c" defaultValue={cat} className="sd-input w-full">
              <option value="">Semua</option>
              {cats.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px] font-black tracking-[.08em] text-slate-500 uppercase">Jenis</span>
            <select name="t" defaultValue={kind ?? ""} className="sd-input w-full">
              <option value="">Semua</option>
              {(Object.keys(KIND_LABEL) as MoveKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
            </select>
          </label>
          <div className="flex items-end gap-2">
            {onlyOut && <input type="hidden" name="x" value="1" />}
            <button type="submit" className="sd-btn primary w-full justify-center">Terapkan</button>
          </div>
        </form>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href={link({ x: onlyOut ? null : "1" })} prefetch={false} className={`sd-btn !text-sm ${onlyOut ? "primary" : ""}`}>
            <AlertTriangle className="size-4" /> Keluar bukan sales{sum.outNotSales ? ` · ${num(sum.outNotSales)} pcs` : ""}
          </Link>
          {(q.q || cat || kind || onlyOut || q.from || q.to) && <Link href="/stock-ledger" prefetch={false} className="sd-btn !text-sm">Reset filter</Link>}
        </div>
      </Panel>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Stok awal" value={num(sum.open)} sub={dmy(from)} />
        <Stat label="Barang masuk" tone="green" value={sign(sum.byKind.terima)} sub="terima PO / DO" />
        <Stat label="Sales" tone="rose" value={sign(sum.byKind.sales)} sub="terjual (net retur)" />
        <Stat label="Transfer" tone="amber" value={sign(sum.byKind.transfer)} sub="ke / dari toko lain" />
        <Stat label="Retur · Stock take" tone="violet" value={sign(sum.byKind.retur + sum.byKind.take + sum.byKind.lain)} sub="retur supplier, selisih SO" />
        <Stat label="Stok akhir" tone="blue" value={num(sum.close)} sub={`${dmy(to)} · ${num(sum.articles)} artikel`} />
      </div>

      {single && (
        <Panel title="Kartu stok artikel" desc={`${single.name} · ${single.article}`}>
          <ul className="divide-y divide-dashed divide-slate-200 dark:divide-slate-800">
            <li className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="w-14 font-bold text-slate-500">{dm(from)}</span>
              <span className="flex-1">Stok awal</span>
              <span className="text-lg font-black">{num(single.open)}</span>
            </li>
            {[...all].reverse().map((m, i) => (
              <li key={i} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="w-14 font-bold text-slate-500">{dm(m.date)}</span>
                <span className="flex flex-1 flex-wrap items-center gap-1.5">
                  <span className={`sd-badge ${TONE[m.kind]}`}>{COL_LABEL[m.col]}</span>
                  <b className={m.qty < 0 ? "text-rose-600" : "text-emerald-600"}>{sign(m.qty)}</b>
                  {note(m) && <span className={`text-xs ${outNotSales(m) ? "font-bold text-rose-600" : "text-slate-500"}`}>{note(m)}</span>}
                </span>
                <span className="text-lg font-black">{num(m.after)}</span>
              </li>
            ))}
          </ul>
          {single.outNotSales > 0 && (
            <p className="mt-3 flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span><b>{num(single.outNotSales)} pcs keluar bukan dari sales</b> (transfer / retur / stock take). Cek bukti transfer atau berita acara SO.</span>
            </p>
          )}
        </Panel>
      )}

      {!single && arts.length > 0 && (
        <Panel title="Ringkasan per artikel" desc={`${num(arts.length)} artikel · yang ada barang keluar bukan sales di atas. Ketuk artikel untuk kartu stoknya.`}>
          <div className="sd-table-wrap">
            <table className="sd-table">
              <thead>
                <tr><th>Artikel</th><th className="text-right">Awal</th><th className="text-right">Masuk</th><th className="text-right">Sales</th><th className="text-right">Transfer</th><th className="text-right">Retur/SO</th><th className="text-right">Akhir</th><th className="text-right">Keluar bukan sales</th></tr>
              </thead>
              <tbody>
                {arts.slice(0, 100).map((a) => (
                  <tr key={a.article}>
                    <td className="!whitespace-normal"><Link href={link({ q: a.article })} prefetch={false} className="font-bold hover:underline">{a.name}</Link><div className="text-xs text-slate-500">{a.article} · {categoryOf(a.article, sohCat)}</div></td>
                    <td className="text-right">{num(a.open)}</td>
                    <td className="text-right text-emerald-600">{a.byKind.terima ? sign(a.byKind.terima) : "–"}</td>
                    <td className="text-right text-rose-600">{a.byKind.sales ? sign(a.byKind.sales) : "–"}</td>
                    <td className="text-right text-amber-600">{a.byKind.transfer ? sign(a.byKind.transfer) : "–"}</td>
                    <td className="text-right text-violet-600">{a.byKind.retur + a.byKind.take + a.byKind.lain ? sign(a.byKind.retur + a.byKind.take + a.byKind.lain) : "–"}</td>
                    <td className="text-right font-bold">{num(a.close)}</td>
                    <td className="text-right">{a.outNotSales ? <span className="sd-badge red">{num(a.outNotSales)} pcs</span> : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {arts.length > 100 && <p className="mt-3 text-xs text-slate-500">Menampilkan 100 dari {num(arts.length)} artikel — persempit dengan cari / kategori.</p>}
        </Panel>
      )}

      <Panel title="Pergerakan stok" desc={`${num(moves.length)} pergerakan${moves.length > ROW_LIMIT ? ` · tampil ${ROW_LIMIT} terbaru (semua ada di Excel)` : ""}`} right={<LedgerExcel rows={excel} name={`Stock Ledger ${dmy(from).replace(/\//g, "-")} sd ${dmy(to).replace(/\//g, "-")}`} />}>
        {moves.length === 0 ? (
          <div><EmptyBlock title="Tidak ada pergerakan" need={false}>Tidak ada pergerakan stok untuk filter ini.</EmptyBlock></div>
        ) : (
          <>
            <div className="sd-table-wrap hidden md:block">
              <table className="sd-table">
                <thead>
                  <tr><th>Tanggal</th><th>Artikel</th><th>Jenis</th><th>Keterangan</th><th className="text-right">Qty</th><th className="text-right">Saldo</th></tr>
                </thead>
                <tbody>
                  {moves.slice(0, ROW_LIMIT).map((m, i) => (
                    <tr key={i}>
                      <td>{dmy(m.date)}</td>
                      <td className="!whitespace-normal"><Link href={link({ q: m.article })} prefetch={false} className="font-bold hover:underline">{m.name}</Link><div className="text-xs text-slate-500">{m.article}</div></td>
                      <td><span className={`sd-badge ${TONE[m.kind]}`}>{COL_LABEL[m.col]}</span></td>
                      <td className={`!whitespace-normal text-xs ${outNotSales(m) ? "font-bold text-rose-600" : "text-slate-500"}`}>{note(m)}</td>
                      <td className={`text-right font-black ${m.qty < 0 ? "text-rose-600" : "text-emerald-600"}`}>{sign(m.qty)}</td>
                      <td className="text-right font-bold">{num(m.after)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
              {moves.slice(0, ROW_LIMIT).map((m, i) => (
                <li key={i} className="flex justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5"><span className={`sd-badge ${TONE[m.kind]}`}>{COL_LABEL[m.col]}</span><span className="text-xs font-bold text-slate-500">{dmy(m.date)}</span></div>
                    <Link href={link({ q: m.article })} prefetch={false} className="mt-1 block font-bold">{m.name}</Link>
                    <div className="text-xs text-slate-500">{m.article}</div>
                    {note(m) && <div className={`text-xs ${outNotSales(m) ? "font-bold text-rose-600" : "text-slate-500"}`}>{note(m)}</div>}
                  </div>
                  <div className="shrink-0 text-right">
                    <div className={`text-lg font-black ${m.qty < 0 ? "text-rose-600" : "text-emerald-600"}`}>{sign(m.qty)}</div>
                    <div className="text-xs text-slate-500">saldo {num(m.after)}</div>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </Panel>
    </div>
  );
}
