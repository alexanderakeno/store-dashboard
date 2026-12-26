"use client";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, FileText, Loader2, RefreshCw, Sparkles, Upload, X } from "lucide-react";
import { fpFileName, fpMissing, type FpForm, type FpRead } from "@/lib/domain/fakturPajak";
import { base64, encode, kb, readFiles, type SrcPage } from "./PettyCashApp";
import { loadPdfJs } from "./pdfText";
import { postJson } from "./postJson";
import { buildFakturPajakPdf } from "./fakturPajakPdf";

/** Final PDF must stay under 2 MB (portal limit) — aim a bit lower. */
const MAX_PDF = 1_900_000;
/** Compression ladder for the photo pages: pixel budget per page + JPEG quality. */
const LEVELS = [
  { px: 1_600_000, q: 0.6 }, { px: 1_250_000, q: 0.5 }, { px: 1_000_000, q: 0.45 }, { px: 800_000, q: 0.4 },
  { px: 620_000, q: 0.36 }, { px: 480_000, q: 0.32 }, { px: 360_000, q: 0.28 },
];

type Slot = "npwp" | "receipt";

function DropZone({ label, hint, busy, multiple, onFiles }: { label: string; hint: string; busy: boolean; multiple: boolean; onFiles: (f: FileList | null) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); onFiles(e.dataTransfer.files); }}
      onClick={() => !busy && ref.current?.click()}
      className={`flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed p-5 text-center ${drag ? "border-blue-500 bg-blue-50" : "border-slate-300"}`}
    >
      {busy ? <Loader2 className="size-6 animate-spin text-blue-600" aria-hidden /> : <Upload className="size-6 text-slate-400" aria-hidden />}
      <p className="text-sm font-bold">{label}</p>
      <p className="text-xs text-slate-500">{hint}</p>
      <input ref={ref} type="file" multiple={multiple} accept=".pdf,application/pdf,image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} />
    </div>
  );
}

function Thumbs({ pages, onRemove, disabled }: { pages: SrcPage[]; onRemove: (id: string) => void; disabled: boolean }) {
  if (!pages.length) return null;
  return (
    <div className="mt-3 flex gap-3 overflow-x-auto pb-1">
      {pages.map((p) => (
        <figure key={p.id} className="relative w-24 shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={p.thumb} alt={p.name} className="h-24 w-24 rounded-lg border border-slate-200 object-cover" />
          <button type="button" aria-label="Hapus" className="absolute top-1 right-1 rounded-full bg-white/90 p-0.5 shadow" onClick={() => onRemove(p.id)} disabled={disabled}><X className="size-3" /></button>
        </figure>
      ))}
    </div>
  );
}

export function FakturPajakApp({ storeCode, today, ai, signer }: { storeCode: string; today: string; ai: boolean; signer: string }) {
  const empty: FpForm = { date: today, companyCode: storeCode, customerName: "", npwpNo: "", npwpName: "", address: "", city: "", postalCode: "", phone: "", invoiceNo: "" };
  const [form, setForm] = useState<FpForm>(empty);
  const [npwp, setNpwp] = useState<SrcPage[]>([]);
  const [receipts, setReceipts] = useState<SrcPage[]>([]);
  const [busy, setBusy] = useState<"" | Slot | "ai" | "pdf">("");
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [out, setOut] = useState<{ url: string; size: number; name: string; stale: boolean } | null>(null);
  const [nameTouched, setNameTouched] = useState(false);
  // the owner's signature (owner-only API, kept in memory only) + whether to put it on the form
  const [sig, setSig] = useState<Uint8Array | null>(null);
  const [useSig, setUseSig] = useState(true);
  useEffect(() => {
    fetch("/api/faktur-pajak/signature", { cache: "no-store" })
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((b) => b && setSig(new Uint8Array(b)))
      .catch(() => {});
  }, []);

  useEffect(() => setOut((o) => (o ? { ...o, stale: true } : o)), [form, npwp, receipts, useSig]);
  useEffect(() => {
    const idle = (window as unknown as { requestIdleCallback?: (cb: () => void) => void }).requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 1500));
    idle(() => void loadPdfJs().catch(() => {}));
  }, []);

  const set = (patch: Partial<FpForm>) => setForm((f) => ({ ...f, ...patch }));
  const missing = fpMissing(form);
  const name = fpFileName(form.companyCode, form.invoiceNo, form.date);

  async function build(f: FpForm, rs: SrcPage[], np: SrcPage[]) {
    setBusy("pdf");
    setErr("");
    try {
      // from the form being built (right after an AI read the rendered `name` is still the old one)
      const file = fpFileName(f.companyCode, f.invoiceNo, f.date);
      const title = file.replace(/\.pdf$/, "");
      let bytes: Uint8Array | null = null;
      for (let li = 0; li < LEVELS.length; ) {
        const lv = LEVELS[li];
        const [ri, ni] = await Promise.all([Promise.all(rs.map((p) => encode(p, lv.px, lv.q, false))), Promise.all(np.map((p) => encode(p, lv.px, lv.q, false)))]);
        bytes = await buildFakturPajakPdf(f, ri, ni, title, { name: signer, png: useSig ? sig : null });
        if (bytes.length <= MAX_PDF) break;
        const want = (lv.px * MAX_PDF * 0.9) / bytes.length;
        const jump = LEVELS.findIndex((x, k) => k > li && x.px <= want);
        li = jump > li ? jump : li + 1;
      }
      if (!bytes) throw new Error("PDF gagal dibuat");
      if (bytes.length > MAX_PDF) throw new Error(`PDF masih ${kb(bytes.length)} — kurangi jumlah foto struk.`);
      const b = bytes;
      setOut((o) => {
        if (o) URL.revokeObjectURL(o.url);
        return { url: URL.createObjectURL(new Blob([b as BlobPart], { type: "application/pdf" })), size: b.length, name: file, stale: false };
      });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  /** NPWP (+ first 2 receipt pages for the invoice number) → form fields, then the PDF when nothing is missing. */
  async function read(np: SrcPage[], rs: SrcPage[]) {
    if (!ai || !np.length) return;
    setBusy("ai");
    setErr("");
    setNote("");
    try {
      const img = async (p: SrcPage) => base64(new Blob([(await encode(p, 1_200_000, 0.75, false)).bytes as BlobPart], { type: "image/jpeg" }));
      const body = { npwp: await Promise.all(np.slice(0, 2).map(img)), receipts: await Promise.all(rs.slice(0, 2).map(img)) };
      let r: FpRead | null = null;
      let last = "";
      // the AI service is sometimes busy: 3 tries, waiting longer each time
      for (let attempt = 0; attempt < 3 && !r; attempt++) {
        if (attempt) await new Promise((ok) => setTimeout(ok, attempt * 8_000));
        try {
          const res = await postJson("/api/faktur-pajak/extract", body);
          const j = (await res.json().catch(() => ({}))) as FpRead & { error?: string };
          if (!res.ok) throw new Error(j.error ?? `HTTP ${res.status}`);
          r = j;
        } catch (e) {
          last = (e as Error).message;
        }
      }
      if (!r) throw new Error(`NPWP gagal dibaca otomatis (${last}). Isi data di bawah secara manual.`);
      const next: FpForm = {
        ...form,
        customerName: r.name || form.customerName,
        npwpNo: r.npwp || form.npwpNo,
        npwpName: nameTouched ? form.npwpName : r.name || form.npwpName,
        address: r.address || form.address,
        city: r.city || form.city,
        postalCode: r.postalCode || form.postalCode,
        invoiceNo: r.invoiceNo || form.invoiceNo,
      };
      setForm(next);
      if (!r.postalCode) setNote("Kode pos tidak tertulis di kartu NPWP — isi manual kalau perlu.");
      if (!fpMissing(next).length) await build(next, rs, np);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy((b) => (b === "ai" ? "" : b));
    }
  }

  async function add(slot: Slot, list: FileList | null) {
    const files = Array.from(list ?? []);
    if (!files.length) return;
    setErr("");
    setBusy(slot);
    let added: SrcPage[];
    try {
      added = await readFiles(files);
    } catch (e) {
      setErr((e as Error).message);
      setBusy("");
      return;
    }
    setBusy("");
    if (slot === "npwp") {
      const np = [...npwp, ...added].slice(0, 2);
      if (npwp.length + added.length > 2) setNote("Kartu NPWP maks. 2 halaman (depan & belakang) — sisanya tidak dipakai.");
      setNpwp(np);
      await read(np, receipts);
    } else {
      const rs = [...receipts, ...added];
      setReceipts(rs);
      // invoice number comes from the receipt: read again when the NPWP is already there but no invoice yet
      if (npwp.length && !form.invoiceNo) await read(npwp, rs);
    }
  }

  function reset() {
    setForm(empty);
    setNpwp([]);
    setReceipts([]);
    setErr("");
    setNote("");
    setNameTouched(false);
    setOut((o) => {
      if (o) URL.revokeObjectURL(o.url);
      return null;
    });
  }

  const field = "sd-input w-full";
  const input = (label: string, k: keyof FpForm, o: { placeholder?: string; wide?: boolean; upper?: boolean } = {}) => (
    <label className={o.wide ? "sm:col-span-2" : ""}>
      <span className="sd-label">{label}</span>
      <input
        className={field}
        value={form[k]}
        placeholder={o.placeholder}
        onChange={(e) => {
          if (k === "npwpName") setNameTouched(true);
          set({ [k]: o.upper ? e.target.value.toUpperCase() : e.target.value } as Partial<FpForm>);
        }}
      />
    </label>
  );

  return (
    <div className="space-y-5">
      <section className="sd-panel p-5 sm:p-6">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-black sm:text-lg">1. Upload NPWP & struk</h3>
            <p className="mt-1 text-sm text-slate-500">{ai ? "Data NPWP dibaca otomatis lalu PDF langsung dibuat." : "Pembacaan otomatis belum aktif (API key AI belum diisi) — isi data secara manual."} Foto JPG/PNG atau PDF.</p>
          </div>
          {(npwp.length > 0 || receipts.length > 0) && <button type="button" className="sd-btn" onClick={reset} disabled={!!busy}><X className="size-4" aria-hidden /> Mulai baru</button>}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <DropZone label="Kartu NPWP" hint="depan (dan belakang, opsional)" busy={busy === "npwp" || busy === "ai"} multiple onFiles={(f) => void add("npwp", f)} />
            <Thumbs pages={npwp} disabled={!!busy} onRemove={(id) => setNpwp((ps) => ps.filter((p) => p.id !== id))} />
          </div>
          <div>
            <DropZone label="Struk & bukti bayar" hint="struk penjualan, slip EDC — boleh beberapa foto" busy={busy === "receipt"} multiple onFiles={(f) => void add("receipt", f)} />
            <Thumbs pages={receipts} disabled={!!busy} onRemove={(id) => setReceipts((ps) => ps.filter((p) => p.id !== id))} />
          </div>
        </div>
        {busy === "ai" && <p className="mt-3 flex items-center gap-2 text-sm text-blue-700"><Loader2 className="size-4 animate-spin" aria-hidden /> Membaca NPWP dengan AI…</p>}
      </section>

      <section className="sd-panel p-5 sm:p-6">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-black sm:text-lg">2. Cek data form</h3>
            <p className="mt-1 text-sm text-slate-500">Sesuaikan kalau ada yang kurang tepat. Kolom lain di form (Fax, Contact Person, Sales Conditions, tanda tangan) dibiarkan kosong seperti contoh.</p>
          </div>
          {ai && npwp.length > 0 && <button type="button" className="sd-btn" disabled={!!busy} onClick={() => void read(npwp, receipts)}><RefreshCw className="size-4" aria-hidden /> Baca ulang NPWP</button>}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {input("Customer Name", "customerName", { placeholder: "PT. Nama Perusahaan" })}
          {input("NPWP name", "npwpName", { placeholder: "sama dengan Customer Name" })}
          {input("NPWP No.", "npwpNo", { placeholder: "0000.0000.0000.0000" })}
          {input("No. Invoice (struk)", "invoiceNo", { placeholder: "mis. 100012425 — untuk nama file" })}
          {input("Address", "address", { wide: true, upper: true })}
          {input("City", "city", { placeholder: "JAKARTA PUSAT, DKI JAKARTA", upper: true })}
          {input("Postal Code", "postalCode", { placeholder: "10610" })}
          {input("Phone No. (opsional)", "phone")}
          {input("Date (form)", "date", { placeholder: "dd/mm/yyyy" })}
          {input("Company Code", "companyCode")}
          <label className="flex items-end gap-2 pb-2 text-sm">
            <input type="checkbox" checked={useSig} disabled={!sig} onChange={(e) => setUseSig(e.target.checked)} /> Tanda tangan {signer} di Sales Admin{!sig && " (belum termuat)"}
          </label>
        </div>
        {note && <p className="mt-3 text-sm text-amber-700">{note}</p>}
      </section>

      <section className="sd-panel p-5 sm:p-6">
        <h3 className="text-base font-black sm:text-lg">3. PDF Faktur Pajak</h3>
        <p className="mt-1 text-sm text-slate-500">Halaman 1 = form, berikutnya foto struk, terakhir kartu NPWP. Dikompres otomatis sampai di bawah 2 MB.</p>
        {missing.length > 0 && <p className="mt-3 flex items-center gap-2 text-sm text-amber-700"><AlertTriangle className="size-4" aria-hidden /> Belum diisi: {missing.join(", ")}.</p>}
        {npwp.length === 0 && <p className="mt-2 text-sm text-amber-700">Foto kartu NPWP belum diupload.</p>}
        {err && <p className="mt-3 flex items-center gap-2 text-sm text-rose-600"><AlertTriangle className="size-4" aria-hidden /> {err}</p>}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" className="sd-btn primary" disabled={!!busy || missing.length > 0 || npwp.length === 0} onClick={() => void build(form, receipts, npwp)}>
            {busy === "pdf" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <FileText className="size-4" aria-hidden />} {out ? "Buat ulang PDF" : "Buat PDF"}
          </button>
          {out && (
            <a className={`sd-btn ${out.stale ? "" : "success"}`} href={out.url} download={out.name}>
              <Download className="size-4" aria-hidden /> {out.name} · {kb(out.size)}
            </a>
          )}
          {out && !out.stale && <span className="flex items-center gap-1 text-sm text-emerald-700"><CheckCircle2 className="size-4" aria-hidden /> di bawah 2 MB</span>}
          {out?.stale && <span className="text-sm text-amber-700">Ada perubahan — klik Buat ulang PDF.</span>}
          {ai && <span className="ml-auto flex items-center gap-1 text-xs text-slate-500"><Sparkles className="size-3.5" aria-hidden /> Baca otomatis aktif</span>}
        </div>
        {out && !out.stale && <iframe title="Pratinjau PDF" src={out.url} className="mt-4 h-[70vh] w-full rounded-xl border border-slate-200 max-sm:hidden" />}
        <p className="mt-3 text-xs text-slate-400">File disimpan sebagai {name}. Foto diproses di browser; untuk pembacaan otomatis foto NPWP dikirim sementara ke layanan AI dan tidak disimpan.</p>
      </section>
    </div>
  );
}
