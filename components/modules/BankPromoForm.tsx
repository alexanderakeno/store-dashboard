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
export function BankPromoForm({ existing = [] }: { existing?: Array<{ id: string; title: string }> }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState<"" | "read" | "save">("");
  const [wait, setWait] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const pick = async (f: File | undefined) => {
    setDraft(null);
    setMsg(null);
    if (!f) return;
    if (f.size > MAX_FILE) return setMsg({ ok: false, text: "File lebih dari 3 MB. Kompres / pecah PDF-nya dulu." });
    setBusy("read");
    try {
      let body: Record<string, string>;
      if (/\.xlsx?$/i.test(f.name)) {
        const XLSX = await loadSheetJS();
        const wb = XLSX.read(new Uint8Array(await f.arrayBuffer()), { type: "array" });
        const grids: Grids = Object.fromEntries(wb.SheetNames.map((name) => [name, XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null, blankrows: true }) as unknown[][]]));
        // our own Excel layout: read right here, no AI, no quota, instant
        if (isTemplate(grids)) {
          const d = cleanLetter(parseTemplate(grids, f.name), f.name);
          if (!d.items.length) throw new Error("Sheet Promo kosong: isi minimal satu baris bank / BNPL");
          setDraft(d);
          setMsg({ ok: true, text: "Dibaca langsung dari Format Promo Dashboard (tanpa AI)." });
          return;
        }
        const text = wb.SheetNames.map((name) => `### ${name}\n${grids[name].map((r) => r.map((c) => String(c ?? "").trim()).join(" | ").replace(/( \| )+$/, "")).filter((l) => l.replace(/[| ]/g, "")).join("\n")}`).join("\n\n");
        body = { name: f.name, text: text.slice(0, 190_000) };
      } else {
        const mime = f.type === "application/pdf" || /\.pdf$/i.test(f.name) ? "application/pdf" : f.type;
        body = { name: f.name, mime, data: await toBase64(f) };
      }
      const k = await hashOf(body.text ?? body.data ?? "");
      const hit = cacheGet(k);
      if (hit) {
        setDraft({ ...hit, source: f.name });
        setMsg({ ok: true, text: "File ini sudah pernah dibaca, hasilnya dipakai lagi (tanpa AI)." });
        return;
      }
      // AI busy / out of quota: wait and try again by itself (2×) instead of failing at once
      for (let attempt = 0; ; attempt++) {
        const r = await postJson("/api/bank-promo/extract", body);
        const j = await r.json().catch(() => ({}));
        if (r.ok) {
          cacheSet(k, j.letter as Draft);
          setDraft(j.letter as Draft);
          break;
        }
        const err = String(j.error ?? `Gagal (HTTP ${r.status})`);
        if (attempt >= 2 || !(BUSY.test(err) || r.status >= 500)) throw new Error(err);
        for (let s = 30 * (attempt + 1); s > 0; s--) {
          setWait(`AI sedang penuh, coba lagi otomatis dalam ${s} detik… (${attempt + 1}/2)`);
          await sleep(1000);
        }
        setWait("");
      }
    } catch (e) {
      const m = (e as Error).message;
      setMsg({ ok: false, text: BUSY.test(m) ? `${m}. AI gratis sedang penuh / kuota habis. Cara tanpa AI: download Format Promo Dashboard, isi (atau minta Claude mengisikan dari program letter), lalu upload file itu.` : m });
    } finally {
      setWait("");
      setBusy("");
    }
  };

  const save = async () => {
    if (!draft) return;
    const same = existing.find((e) => e.id === draft.id);
    if (same && !confirm(`Program "${same.title}" sudah ada dan akan DIGANTI dengan file ini.\nVersi lama tetap disimpan sebagai cadangan dan bisa dipulihkan.\n\nLanjutkan?`)) return;
    setBusy("save");
    setMsg(null);
    try {
      const r = await postJson("/api/bank-promo", { letter: draft });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `Gagal (HTTP ${r.status})`);
      setMsg({ ok: true, text: j.message ?? "Tersimpan" });
      setDraft(null);
      if (input.current) input.current.value = "";
      router.refresh();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy("");
    }
  };

  const remove = (id: string) => setDraft((d) => (d ? { ...d, items: d.items.filter((i) => i.id !== id) } : d));

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-500">
        <b>Paling cepat & tanpa kuota:</b> isi <button type="button" className="font-semibold text-blue-600 underline" onClick={() => void downloadTemplate(null)}>Format Promo Dashboard (Excel)</button> lalu upload; dibaca langsung tanpa AI.
        Bisa juga upload <b>program letter</b> apa saja (PDF, foto, atau Excel): promo bank umum, atau promo khusus brand Android / Apple. AI membaca isinya dan memilih
        masuk ke Promo Bank, Promo Android, atau Promo Apple (bisa diganti sebelum disimpan). Upload ulang file dengan nama yang sama akan menimpa versi lama.
      </p>
      <label className="relative flex min-h-[84px] cursor-pointer items-center gap-3 rounded-2xl border-2 border-dashed border-slate-300 p-4 dark:border-slate-700">
        <input ref={input} type="file" accept=".pdf,.xlsx,.xls,image/jpeg,image/png,application/pdf" disabled={!!busy} className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} />
        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-500 dark:bg-slate-800">{busy === "read" ? <Loader2 className="size-6 animate-spin" /> : <FileText className="size-6" />}</span>
        <span className="min-w-0 flex-1">
          <span className="block font-bold text-slate-950">{wait || (busy === "read" ? "Membaca file… (Format Promo Dashboard: instan · AI: ± 30–60 detik)" : "Pilih file program letter")}</span>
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
      {draft && existing.some((e) => e.id === draft.id) && (
        <div className="alert warn small">Program dengan nama ini sudah ada. Menyimpan akan mengganti versi lama (versi lama masuk cadangan dan bisa dipulihkan). Kalau ini program lain, ubah nama Program di file.</div>
      )}
      {draft && draft.items.length > 0 && (
        <button type="button" className="sd-btn primary w-full justify-center !py-3 !text-base" onClick={() => void save()} disabled={!!busy}>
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
