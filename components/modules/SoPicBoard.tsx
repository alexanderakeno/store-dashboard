"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Loader2, Settings2, Shuffle, Save } from "lucide-react";
import { brandKey, type SoBrand } from "@/lib/domain/soForm";
import { balanceBrands, picGroups } from "@/lib/domain/soPic";
import { downloadSoForm } from "./SoFormDownload";

const nf = new Intl.NumberFormat("id-ID");
const initials = (n: string) => n.split(/\s+/).slice(0, 2).map((w) => w[0] ?? "").join("").toUpperCase();

function DownloadButton({ qs, label, className = "sd-btn primary w-full justify-center" }: { qs: string; label: string; className?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <div>
      <button
        type="button"
        className={className}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            await downloadSoForm(qs);
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Download className="size-4" aria-hidden />} {label}
      </button>
      {error && <p className="mt-1 text-xs text-rose-600" role="alert">{error}</p>}
    </div>
  );
}

/**
 * Stock opname accessories per PIC: one card per PIC (brands, articles, pcs, share) with its own PDF,
 * all PICs in one PDF, and (admin) the PIC setup — names, brand → PIC, even split.
 */
export function SoPicBoard({ brands, staff, sohDate, isAdmin, suggestions, apple }: { brands: SoBrand[]; staff: string[]; sohDate: string; isAdmin: boolean; suggestions: string[]; apple?: { articles: number; qty: number } | null }) {
  const [editing, setEditing] = useState(isAdmin && !staff.length);
  const articles = brands.reduce((a, b) => a + b.articles, 0);
  const qty = brands.reduce((a, b) => a + b.qty, 0);
  const groups = picGroups(brands, staff).filter((g) => g.brands.length);
  const orphan = brands.filter((b) => !staff.includes(b.pic));
  const avg = staff.length ? qty / staff.length : 0;
  const maxQty = Math.max(1, ...groups.map((g) => g.qty));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {[
          ["Brand", nf.format(brands.length)],
          ["Artikel", nf.format(articles)],
          ["Pcs", nf.format(qty)],
          ["Rata-rata / PIC", staff.length ? `± ${nf.format(Math.round(avg))} pcs` : "—"],
        ].map(([k, v]) => (
          <div key={k} className="rounded-2xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-900">
            <p className="text-xs text-slate-500">{k}</p>
            <p className="text-xl font-black tabular-nums">{v}</p>
          </div>
        ))}
      </div>

      {apple && (
        <section className="flex flex-col gap-3 rounded-2xl border border-slate-900 bg-slate-900 p-4 text-white sm:flex-row sm:items-center dark:border-slate-600" aria-label="Form SO Apple harian">
          <div className="min-w-0 flex-1">
            <p className="font-black">Form SO Apple · harian</p>
            <p className="text-xs text-slate-300">Aksesoris Apple (termasuk AirPods) · {nf.format(apple.articles)} artikel · {nf.format(apple.qty)} pcs · Qty Sistem = SOH {sohDate} · terpisah dari SO mingguan per PIC</p>
          </div>
          <DownloadButton qs="?apple=1" label="Download Form SO Apple (PDF)" className="sd-btn w-full justify-center sm:w-auto" />
        </section>
      )}

      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center dark:border-slate-700 dark:bg-slate-900">
        <div className="min-w-0 flex-1">
          <p className="font-black">Semua PIC sekaligus · mingguan</p>
          <p className="text-xs text-slate-500">1 PDF: ringkasan + form tiap brand, urut per PIC · Qty Sistem = SOH {sohDate} · tanpa Apple, Qoala/Koala &amp; provider</p>
        </div>
        <div className="flex gap-2">
          <DownloadButton qs="" label="Download Semua (PDF)" className="sd-btn primary justify-center" />
          {isAdmin && (
            <button type="button" className="sd-btn justify-center" onClick={() => setEditing((v) => !v)} aria-expanded={editing}>
              <Settings2 className="size-4" aria-hidden /> Atur PIC
            </button>
          )}
        </div>
      </section>

      {isAdmin && editing && <SoPicEditor brands={brands} staff={staff} suggestions={suggestions} onDone={() => setEditing(false)} />}

      {!staff.length && !editing && (
        <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">Belum ada PIC. {isAdmin ? "Klik Atur PIC untuk mengisi nama PIC." : "Minta admin mengatur PIC."}</p>
      )}

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {groups.map((g) => {
          const heavy = avg > 0 && g.qty > avg * 1.15 && g.brands.length === 1;
          return (
            <article key={g.pic} className="flex flex-col gap-2.5 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
              <div className="flex items-center gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-blue-50 font-black text-blue-600 dark:bg-blue-950/50">{initials(g.pic)}</span>
                <div className="min-w-0">
                  <p className="truncate font-black">{g.pic}</p>
                  <p className="text-xs text-slate-500">
                    {g.brands.length} brand · {nf.format(g.articles)} artikel · <b className="text-slate-700 dark:text-slate-200">{nf.format(g.qty)} pcs</b>
                  </p>
                </div>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <span className={`block h-full rounded-full ${heavy ? "bg-amber-500" : "bg-blue-600"}`} style={{ width: `${Math.max(3, (g.qty / maxQty) * 100)}%` }} />
              </div>
              <p className="text-xs text-slate-500">
                {qty ? ((g.qty / qty) * 100).toFixed(1).replace(".", ",") : 0}% dari total pcs{heavy && <b className="text-amber-700"> · 1 brand besar, tidak bisa dipecah</b>}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {g.brands.map((b) => (
                  <span key={b.brand} className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11.5px] text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    {b.brand} <b className="text-slate-900 dark:text-slate-100">{nf.format(b.qty)}</b>
                  </span>
                ))}
              </div>
              <div className="mt-auto pt-1">
                <DownloadButton qs={`?pic=${encodeURIComponent(g.pic)}`} label="Download Form SO (PDF)" />
              </div>
            </article>
          );
        })}
      </div>

      {orphan.length > 0 && staff.length > 0 && (
        <p className="text-sm text-amber-700">Belum ada PIC: {orphan.map((b) => b.brand).join(", ")}</p>
      )}
    </div>
  );
}

function SoPicEditor({ brands, staff, suggestions, onDone }: { brands: SoBrand[]; staff: string[]; suggestions: string[]; onDone: () => void }) {
  const router = useRouter();
  const [names, setNames] = useState(staff.join("\n"));
  const list = useMemo(() => [...new Set(names.split("\n").map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean))].slice(0, 20), [names]);
  const [pick, setPick] = useState<Record<string, string>>(() => Object.fromEntries(brands.map((b) => [brandKey(b.brand), b.pic])));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const loads = new Map(list.map((n) => [n, { qty: 0, articles: 0, brands: 0 }]));
  for (const b of brands) {
    const l = loads.get(pick[brandKey(b.brand)] ?? "");
    if (l) {
      l.qty += b.qty;
      l.articles += b.articles;
      l.brands++;
    }
  }

  const save = async () => {
    setBusy(true);
    setError("");
    setMsg("");
    try {
      const brandsOut = Object.fromEntries(Object.entries(pick).filter(([, v]) => list.includes(v)));
      const r = await fetch("/api/so-pic", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ staff: list, brands: brandsOut }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `Gagal (HTTP ${r.status})`);
      setMsg(j.message ?? "Tersimpan");
      router.refresh();
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const missing = suggestions.filter((s) => !list.includes(s));
  return (
    <section className="space-y-4 rounded-2xl border border-blue-200 bg-blue-50/40 p-4 dark:border-blue-900 dark:bg-blue-950/20" aria-label="Atur PIC">
      <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
        <div className="space-y-2">
          <label className="block text-sm font-black" htmlFor="so-pic-names">Nama PIC (1 baris 1 nama)</label>
          <textarea id="so-pic-names" className="sd-input h-48 w-full font-medium" value={names} onChange={(e) => setNames(e.target.value)} placeholder="Nama lengkap staff" />
          {missing.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {missing.slice(0, 20).map((s) => (
                <button key={s} type="button" className="rounded-full border border-slate-300 bg-white px-2 py-0.5 text-[11.5px] hover:border-blue-400 dark:border-slate-600 dark:bg-slate-900" onClick={() => setNames((v) => `${v.trim() ? `${v.trim()}\n` : ""}${s}`)}>
                  + {s}
                </button>
              ))}
            </div>
          )}
          <button type="button" className="sd-btn w-full justify-center" disabled={!list.length} onClick={() => setPick(balanceBrands(brands, list))}>
            <Shuffle className="size-4" aria-hidden /> Bagi rata otomatis
          </button>
          <ul className="space-y-1 text-xs">
            {list.map((n) => {
              const l = loads.get(n)!;
              return (
                <li key={n} className="flex justify-between gap-2">
                  <span className="truncate">{n}</span>
                  <span className="shrink-0 tabular-nums text-slate-500">{l.brands} brand · {nf.format(l.qty)} pcs</span>
                </li>
              );
            })}
          </ul>
        </div>
        <div className="max-h-[480px] overflow-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-slate-50 text-left text-[11px] tracking-wider text-slate-500 uppercase dark:bg-slate-800">
              <tr><th className="px-3 py-2">Brand</th><th className="px-3 py-2 text-right">Artikel</th><th className="px-3 py-2 text-right">Pcs</th><th className="px-3 py-2">PIC</th></tr>
            </thead>
            <tbody>
              {brands.map((b) => {
                const k = brandKey(b.brand);
                return (
                  <tr key={k} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="px-3 py-1.5 font-semibold">{b.brand}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{nf.format(b.articles)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{nf.format(b.qty)}</td>
                    <td className="px-3 py-1.5">
                      <select className="sd-select w-full" value={list.includes(pick[k]) ? pick[k] : ""} onChange={(e) => setPick((p) => ({ ...p, [k]: e.target.value }))} aria-label={`PIC ${b.brand}`}>
                        <option value="">— otomatis —</option>
                        {list.map((n) => <option key={n} value={n}>{n}</option>)}
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="sd-btn primary" disabled={busy || !list.length} onClick={save}>
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Save className="size-4" aria-hidden />} Simpan PIC
        </button>
        <button type="button" className="sd-btn" onClick={onDone}>Batal</button>
        <span className="text-xs text-slate-500">Brand tanpa pilihan (otomatis) dan brand baru di SOH masuk ke PIC dengan beban paling ringan.</span>
        {msg && <span className="text-sm text-emerald-600">{msg}</span>}
        {error && <span className="text-sm text-rose-600" role="alert">{error}</span>}
      </div>
    </section>
  );
}
