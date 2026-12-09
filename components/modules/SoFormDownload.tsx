"use client";
import { useState } from "react";
import Link from "next/link";
import { ClipboardList, Download, Loader2 } from "lucide-react";
import type { SoBrand } from "@/lib/domain/soForm";

const nf = new Intl.NumberFormat("id-ID");

/** Fetch the SO form PDF (`?brand=` / `?pic=` / all) and save it; throws the server's message. */
export async function downloadSoForm(qs: string) {
  const r = await fetch(`/api/so-form${qs}`);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `Gagal (HTTP ${r.status})`);
  const name = /filename="([^"]+)"/.exec(r.headers.get("Content-Disposition") ?? "")?.[1] ?? "SO-ACC.pdf";
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/**
 * SOH page: download the manual stock opname form (PDF) for accessories — one brand, one PIC's
 * brands or all brands (one printable sheet per brand + summary). Qty Sistem = the latest SOH.
 */
export function SoFormDownload({ brands, sohDate, apple }: { brands: SoBrand[]; sohDate: string; apple?: { articles: number; qty: number } | null }) {
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pics = [...new Set(brands.map((b) => b.pic).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const articles = brands.reduce((a, b) => a + b.articles, 0);
  const qty = brands.reduce((a, b) => a + b.qty, 0);
  const noPic = brands.filter((b) => !b.pic).length;

  const download = async (fixed?: string) => {
    setBusy(true);
    setError("");
    try {
      if (fixed !== undefined) {
        await downloadSoForm(fixed);
        return;
      }
      const [kind, value] = pick ? [pick.slice(0, 1), pick.slice(2)] : ["", ""];
      const qs = kind === "b" ? `?brand=${encodeURIComponent(value)}` : kind === "p" ? `?pic=${encodeURIComponent(value)}` : "";
      await downloadSoForm(qs);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!brands.length) return null;
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-700 dark:bg-slate-900" aria-label="Form stock opname aksesoris">
      <div className="flex flex-wrap items-start gap-3">
        <ClipboardList className="mt-0.5 size-5 shrink-0 text-blue-600" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-baseline justify-between gap-x-3 font-black">Form Stock Opname Aksesoris <Link href="/so-acc" prefetch={false} className="text-xs font-bold text-blue-600 hover:underline">Per PIC →</Link></p>
          <p className="text-xs text-slate-500">
            PDF siap cetak per artikel · tanpa Apple, Qoala/Koala & provider · Qty Sistem = SOH {sohDate} · {nf.format(articles)} artikel · {nf.format(qty)} pcs · {brands.length} brand
            {noPic ? ` · ${noPic} brand belum ada PIC (isi di tab PIC ACC kolom H)` : ""}
          </p>
        </div>
      </div>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <select className="sd-select min-w-0 flex-1" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Pilih brand atau PIC">
          <option value="">Semua brand + ringkasan</option>
          {pics.length > 0 && (
            <optgroup label="Per PIC">
              {pics.map((p) => {
                const own = brands.filter((b) => b.pic === p);
                return <option key={p} value={`p:${p}`}>{p} — {own.length} brand · {nf.format(own.reduce((a, b) => a + b.qty, 0))} pcs</option>;
              })}
            </optgroup>
          )}
          <optgroup label="Per brand">
            {brands.map((b) => (
              <option key={b.brand} value={`b:${b.brand}`}>{b.brand} — {b.articles} artikel · {nf.format(b.qty)} pcs{b.pic ? ` · ${b.pic}` : ""}</option>
            ))}
          </optgroup>
        </select>
        <button type="button" className="sd-btn primary justify-center" onClick={() => download()} disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Download className="size-4" aria-hidden />} Download Form SO
        </button>
        {apple && (
          <button type="button" className="sd-btn justify-center" onClick={() => download("?apple=1")} disabled={busy} title={`Aksesoris Apple · ${apple.articles} artikel · ${apple.qty} pcs`}>
            <Download className="size-4" aria-hidden /> Form SO Apple (harian)
          </button>
        )}
      </div>
      {error && <p className="mt-2 text-sm text-rose-600" role="alert">{error}</p>}
    </section>
  );
}
