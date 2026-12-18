"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Download, FileText, Loader2, Upload } from "lucide-react";
import { cleanLetter, itemHeadline } from "@/lib/domain/bankPromo";
import { isTemplate, letterToTemplate, parseTemplate, TEMPLATE_SHEET, TERMS_SHEET, type Grids } from "@/lib/parsers/promoTemplate";
import type { BankPromoLetter, PromoCategory } from "@/types/bankPromo";
import { loadSheetJS } from "./ImportRawForm";
import { postJson } from "./postJson";

type Draft = Omit<BankPromoLetter, "updatedAt" | "updatedBy">;

const MAX_FILE = 3_000_000;
const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}`;

type XlsxWrite = { utils: { aoa_to_sheet: (r: unknown[][]) => unknown; book_new: () => unknown; book_append_sheet: (b: unknown, s: unknown, n: string) => void }; writeFile: (b: unknown, n: string) => void };

/** Save a letter (or the empty example) as a "Format Promo Dashboard" Excel file. */
export async function downloadTemplate(l: Pick<BankPromoLetter, "title" | "category" | "brand" | "terms" | "items"> | null) {
  const X = (await loadSheetJS()) as unknown as XlsxWrite;
  const t = letterToTemplate(l ?? {
    title: "Nama Program", category: "bank", brand: "", terms: ["Tulis satu syarat per baris."],
    items: [
      { id: "", kind: "bank", provider: "BCA", name: "Direct Discount", scheme: "Potong di depan · MOP Cashback Bank", tenor: "3, 6 & 12 bln", tiers: [{ min: 3000000, max: 4999999, value: 200000 }, { min: 5000000, max: null, value: 300000 }], minTrx: null, products: "Semua produk", codes: ["KODEREMARKS"], ranges: [{ from: "2026-12-01", to: "2026-12-31" }], notes: [] },
      { id: "", kind: "bnpl", provider: "Kredivo", name: "True Zero", scheme: "Bunga 0%, tanpa DP, tanpa admin", tenor: "12 bln", tiers: [], minTrx: 5000000, products: "Apple only", codes: [], ranges: [{ from: "2026-12-01", to: "2026-12-31" }], notes: [] },
    ],
  });
  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(t.rows), TEMPLATE_SHEET);
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(t.terms), TERMS_SHEET);
  X.writeFile(wb, l ? `Promo - ${l.title}.xlsx` : "Format Promo Dashboard.xlsx");
}

/** AI results kept per file content, so a retry / re-upload of the same file costs no quota. */
const CACHE = "sd-bankletter:";
async function hashOf(s: string): Promise<string> {
  try {
    const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
    return [...new Uint8Array(d)].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return `${s.length}-${s.slice(0, 40)}`;
  }
}
const cacheGet = (k: string): Draft | null => { try { const v = localStorage.getItem(CACHE + k); return v ? (JSON.parse(v) as Draft) : null; } catch { return null; } };
const cacheSet = (k: string, d: Draft) => { try { localStorage.setItem(CACHE + k, JSON.stringify(d)); } catch { /* storage full / blocked */ } };
const BUSY = /kuota|sibuk|busy|429|503|timeout|terpotong|tidak mengembalikan|HTTP 5/i;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function toBase64(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]+,/, ""));
    r.onerror = () => reject(new Error(`Gagal membaca ${f.name}`));
    r.readAsDataURL(f);
  });
}

/**
 * Import a bank / BNPL program letter (PDF, image or Excel): the AI reads it into promo lines,
 * the admin checks the result, then saves. Several letters can be stored at once.
 */
export function BankPromoForm({ existing = [], sheetUrl = "" }: { existing?: Array<{ id: string; title: string }>; sheetUrl?: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState<"" | "read" | "save">("");
  const [wait, setWait] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  /** Read a file into a promo with the AI (cached per file content, retries by itself when the AI is busy). */
  const readWithAi = async (body: Record<string, string>): Promise<Draft> => {
    const k = await hashOf(body.text ?? body.data ?? "");
    const hit = cacheGet(k);
    if (hit) return hit;
    for (let attempt = 0; ; attempt++) {
      const r = await postJson("/api/bank-promo/extract", body);
      const j = await r.json().catch(() => ({}));
      if (r.ok) {
        cacheSet(k, j.letter as Draft);
        return j.letter as Draft;
      }
      const err = String(j.error ?? `Gagal (HTTP ${r.status})`);
      if (attempt >= 2 || /belum aktif/i.test(err) || !(BUSY.test(err) || r.status >= 500)) throw new Error(err);
      for (let s = 30 * (attempt + 1); s > 0; s--) {
        setWait(`AI sedang penuh, coba lagi otomatis dalam ${s} detik… (${attempt + 1}/2)`);
        await sleep(1000);
      }
      setWait("");
    }
  };

  /** Save a checked letter to the dashboard (asks first when it replaces a program with the same name). */
  const save = async (d: Draft | null = draft) => {
    if (!d) return false;
    const same = existing.find((e) => e.id === d.id);
    if (same && !confirm(`Program "${same.title}" sudah ada dan akan DIGANTI dengan file ini.\nVersi lama tetap disimpan sebagai cadangan dan bisa dipulihkan.\n\nLanjutkan?`)) {
      setDraft(d);
      return false;
    }
    setBusy("save");
    try {
      const r = await postJson("/api/bank-promo", { letter: d });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `Gagal (HTTP ${r.status})`);
      setDraft(null);
      if (input.current) input.current.value = "";
      router.refresh();
      return String(j.message ?? "Tersimpan");
    } catch (e) {
      setDraft(d);
      setMsg({ ok: false, text: (e as Error).message });
      return false;
    } finally {
      setBusy("");
    }
  };

  /**
   * Upload: file → Google Sheet tab "Raw Promo" (cleared first: raw cells in column T+, promo in the template columns A–P)
   * → read back from the sheet → saved to the dashboard. When nothing could be read, the admin fills A–P in the sheet
   * and presses "Ambil dari Google Sheet".
   */
  const pick = async (f: File | undefined) => {
    setDraft(null);
    setMsg(null);
    if (!f) return;
    if (f.size > MAX_FILE) return setMsg({ ok: false, text: "File lebih dari 3 MB. Kompres / pecah PDF-nya dulu." });
    setBusy("read");
    let aiError = "";
    // file → sheet "Raw Promo" (cleared first); returns the promo read back from the sheet's template columns
    const toSheet = async (raw: unknown[][], read: Draft | null): Promise<Draft | null> => {
      const t = read && read.items.length ? letterToTemplate(read) : null;
      setWait('Menyalin ke Google Sheet "Raw Promo"…');
      const r = await postJson("/api/bank-promo/raw", { source: f.name, template: t ? t.rows.slice(1) : [], terms: t ? t.terms.slice(1).map((x) => x[0]) : [], raw });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `Gagal menulis ke Google Sheet (HTTP ${r.status})`);
      return (j.letter as Draft | null) ?? null;
    };
    try {
      let raw: unknown[][] = [];
      let read: Draft | null = null;
      let aiBody: Record<string, string> | null = null;
      if (/\.xlsx?$/i.test(f.name)) {
        const XLSX = await loadSheetJS();
        const wb = XLSX.read(new Uint8Array(await f.arrayBuffer()), { type: "array" });
        const grids: Grids = Object.fromEntries(wb.SheetNames.map((name) => [name, XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null, blankrows: true }) as unknown[][]]));
        raw = wb.SheetNames.flatMap((name) => [[`### ${name}`], ...grids[name].filter((r) => r.some((c) => String(c ?? "").trim()))]);
        if (isTemplate(grids)) read = cleanLetter(parseTemplate(grids, f.name), f.name); // our own layout: no AI
        else {
          const text = wb.SheetNames.map((name) => `### ${name}\n${grids[name].map((r) => r.map((c) => String(c ?? "").trim()).join(" | ").replace(/( \| )+$/, "")).filter((l) => l.replace(/[| ]/g, "")).join("\n")}`).join("\n\n");
          aiBody = { name: f.name, text: text.slice(0, 190_000) };
        }
      } else {
        const mime = f.type === "application/pdf" || /\.pdf$/i.test(f.name) ? "application/pdf" : f.type;
        raw = [[`(file ${mime === "application/pdf" ? "PDF" : "gambar"}: ${f.name} — isi asli tidak bisa disalin ke sheet)`]];
        aiBody = { name: f.name, mime, data: await toBase64(f) };
      }
      // the raw file goes to the sheet right away (even when the AI is slow / busy afterwards)
      let fromSheet = await toSheet(raw, read);
      if (aiBody) {
        setWait("AI mengubah isi file ke template… (± 30–60 detik)");
        read = await readWithAi(aiBody).catch((e: Error) => ((aiError = e.message), null));
        if (read) fromSheet = await toSheet(raw, read);
      }
      if (!fromSheet) {
        setMsg({ ok: false, text: `File sudah masuk Google Sheet "Raw Promo" (isi asli di kolom T). ${aiError ? `AI tidak bisa membaca sekarang (${aiError}). ` : ""}Isi promo di kolom A–P (S&K di kolom R) sheet itu, lalu klik "Ambil dari Google Sheet".` });
        return;
      }
      setWait("Menyimpan ke dashboard…");
      const done = await save({ ...fromSheet, category: read?.category ?? fromSheet.category, brand: read?.brand || fromSheet.brand });
      if (done) setMsg({ ok: true, text: `${done}. Isi file juga tersimpan di Google Sheet "Raw Promo"; kalau ada yang salah, perbaiki di sheet lalu klik "Ambil dari Google Sheet".` });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setWait("");
      setBusy("");
    }
  };

  /** Read what is in "Raw Promo" now (after editing it in Google Sheets) and show it for saving. */
  const fromSheet = async () => {
    setDraft(null);
    setMsg(null);
    setBusy("read");
    try {
      const r = await fetch("/api/bank-promo/raw", { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `Gagal (HTTP ${r.status})`);
      if (!j.letter) throw new Error('Kolom A–P di sheet "Raw Promo" masih kosong');
      setDraft(j.letter as Draft);
      setMsg({ ok: true, text: `Dibaca dari Google Sheet "Raw Promo" (${j.source || "tanpa nama file"}). Cek lalu klik Simpan.` });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy("");
    }
  };

  const remove = (id: string) => setDraft((d) => (d ? { ...d, items: d.items.filter((i) => i.id !== id) } : d));

  return (
    <div className="space-y-3">
      <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-500">
        <li>Upload program letter apa saja (Excel, PDF, foto). Isinya otomatis disalin ke Google Sheet <b>&quot;Raw Promo&quot;</b> (isi lama dihapus dulu).</li>
        <li>Promo diubah ke template di sheet itu (kolom A–P, S&amp;K kolom R), lalu otomatis disimpan ke dashboard dan masuk ke Promo Bank / Android / Apple.</li>
        <li>Kalau AI sedang penuh atau ada yang salah: perbaiki / isi kolom A–P di sheet, lalu klik <b>Ambil dari Google Sheet</b>. Excel dengan <button type="button" className="font-semibold text-blue-600 underline" onClick={() => void downloadTemplate(null)}>Format Promo Dashboard</button> selalu dibaca tanpa AI.</li>
      </ol>
      <label className="relative flex min-h-[84px] cursor-pointer items-center gap-3 rounded-2xl border-2 border-dashed border-slate-300 p-4 dark:border-slate-700">
        <input ref={input} type="file" accept=".pdf,.xlsx,.xls,image/jpeg,image/png,application/pdf" disabled={!!busy} className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} />
        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-500 dark:bg-slate-800">{busy === "read" ? <Loader2 className="size-6 animate-spin" /> : <FileText className="size-6" />}</span>
        <span className="min-w-0 flex-1">
          <span className="block font-bold text-slate-950">{wait || (busy === "read" ? "Membaca file…" : busy === "save" ? "Menyimpan…" : "Pilih file program letter")}</span>
          <span className="block text-sm text-slate-500">PDF / JPG / PNG / XLSX, maks. 3 MB. Paling cepat: Excel dengan Format Promo Dashboard.</span>
        </span>
      </label>

      {draft && (
        <div className="sd-log-acct !block space-y-2 text-sm">
          <p className="flex items-center gap-2 font-bold"><CheckCircle2 className="size-4 text-emerald-600" /> {draft.title}</p>
          <p className="text-slate-600">
            {draft.items.filter((i) => i.kind === "bank").length} promo bank · {draft.items.filter((i) => i.kind === "bnpl").length} promo BNPL · {draft.terms.length} S&amp;K
            {draft.ranges[0] ? ` · ${dm(draft.ranges[0].from)} – ${dm(draft.ranges[draft.ranges.length - 1].to)}` : ""}
          </p>
          <label className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">Masuk ke</span>
            <select className="sd-select !w-auto !min-h-9" value={draft.category ?? "bank"} onChange={(e) => setDraft((d) => (d ? { ...d, category: e.target.value as PromoCategory } : d))}>
              <option value="bank">Promo Bank</option>
              <option value="android">Promo Android</option>
              <option value="apple">Promo Apple</option>
              <option value="po">Promo PO</option>
            </select>
            {draft.category !== "bank" && (
              <input className="sd-input !w-36 !min-h-9" placeholder="Brand" value={draft.brand ?? ""} onChange={(e) => setDraft((d) => (d ? { ...d, brand: e.target.value } : d))} />
            )}
          </label>
          <ul className="max-h-80 divide-y divide-slate-200 overflow-auto rounded-xl border border-slate-200 dark:divide-slate-700 dark:border-slate-700">
            {draft.items.map((it) => (
              <li key={it.id} className="flex items-start gap-2 px-3 py-2">
                <span className="min-w-0 flex-1">
                  <b>{it.provider}</b> · {it.name} <span className="text-slate-500">— {itemHeadline(it)}</span>
                  <span className="block text-xs text-slate-500">
                    {it.ranges.map((r) => `${dm(r.from)}–${dm(r.to)}`).join(", ")}{it.codes.length ? ` · ${it.codes.join(", ")}` : ""}{it.products ? ` · ${it.products}` : ""}
                  </span>
                </span>
                <button type="button" className="text-xs font-semibold text-rose-600" onClick={() => remove(it.id)}>Buang</button>
              </li>
            ))}
          </ul>
          <p className="text-xs text-slate-500">Hasil baca AI bisa salah. Cocokkan dengan PDF asli, lalu buang baris yang tidak perlu.</p>
        </div>
      )}
      {msg && <div className={`alert ${msg.ok ? "ok" : "warn"} small`}>{msg.text}</div>}
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <button type="button" className="sd-btn" onClick={() => void fromSheet()} disabled={!!busy}>Ambil dari Google Sheet</button>
        {sheetUrl && <a href={sheetUrl} target="_blank" rel="noreferrer" className="font-semibold text-blue-600">Buka sheet &quot;Raw Promo&quot; ↗</a>}
      </div>
      {draft && existing.some((e) => e.id === draft.id) && (
        <div className="alert warn small">Program dengan nama ini sudah ada. Menyimpan akan mengganti versi lama (versi lama masuk cadangan dan bisa dipulihkan). Kalau ini program lain, ubah nama Program di file.</div>
      )}
      {draft && draft.items.length > 0 && (
        <button type="button" className="sd-btn primary w-full justify-center !py-3 !text-base" onClick={() => void save().then((m) => m && setMsg({ ok: true, text: m }))} disabled={!!busy}>
          {busy === "save" ? <Loader2 className="size-5 animate-spin" /> : <Upload className="size-5" />} Simpan Promo
        </button>
      )}
    </div>
  );
}

/** Admin button: delete one stored letter. */
export function DeleteLetter({ id, title }: { id: string; title: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const del = async () => {
    if (!confirm(`Hapus promo "${title}"?\nPromo hilang dari halaman, tapi tetap disimpan sebagai cadangan dan bisa dipulihkan.`)) return;
    setBusy(true);
    try {
      const r = await fetch(`/api/bank-promo?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `Gagal (HTTP ${r.status})`);
      router.refresh();
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" className="text-xs font-semibold text-rose-600" onClick={() => void del()} disabled={busy}>
      {busy ? "Menghapus…" : "Hapus"}
    </button>
  );
}

/** Admin button: download a stored letter as Format Promo Dashboard (edit it, upload again = no AI). */
export function LetterExcel({ letter }: { letter: Pick<BankPromoLetter, "title" | "category" | "brand" | "terms" | "items"> }) {
  return (
    <button type="button" className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600" onClick={() => void downloadTemplate(letter)}>
      <Download className="size-3.5" /> Excel
    </button>
  );
}

/** Admin button: put a deleted / replaced letter back. */
export function RestoreLetter({ id, title }: { id: string; title: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!confirm(`Pulihkan promo "${title}"? Kalau ada program aktif dengan nama yang sama, program itu yang masuk cadangan.`)) return;
    setBusy(true);
    try {
      const r = await postJson("/api/bank-promo", { restore: id });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `Gagal (HTTP ${r.status})`);
      router.refresh();
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" className="text-xs font-semibold text-emerald-700" onClick={() => void go()} disabled={busy}>
      {busy ? "Memulihkan…" : "Pulihkan"}
    </button>
  );
}

/** Owner: choose where an uploaded letter is shown (Promo Bank / Android / Apple). */
export function MoveLetter({ id, category, brand }: { id: string; category: PromoCategory; brand: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const move = async (cat: PromoCategory) => {
    let b = brand;
    if (cat !== "bank" && !b) b = (prompt("Brand (mis. Oppo, Samsung, Apple)?", cat === "apple" ? "Apple" : "") ?? "").trim();
    setBusy(true);
    try {
      const r = await postJson("/api/bank-promo", { move: { id, category: cat, brand: b } });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `Gagal (HTTP ${r.status})`);
      router.refresh();
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <select aria-label="Masuk ke promo" className="sd-select !min-h-8 !w-auto !py-1 !text-xs" value={category} disabled={busy} onChange={(e) => void move(e.target.value as PromoCategory)}>
      <option value="bank">Promo Bank</option>
      <option value="android">Promo Android</option>
      <option value="apple">Promo Apple</option>
              <option value="po">Promo PO</option>
    </select>
  );
}
