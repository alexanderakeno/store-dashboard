"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { parseSamsungPromo, type SheetGrid } from "@/lib/parsers/samsungPromo";
import { assembleSamsungPptx, cleanAiSection, pptxSections, pptxSlides, type AiSection, type ZipLike } from "@/lib/parsers/samsungPptx";
import { loadSheetJS } from "./ImportRawForm";
import { postJson } from "./postJson";

type Parsed = Pick<ReturnType<typeof parseSamsungPromo>, "warnings"> & {
  source: string;
  programs: unknown[];
  articles: unknown[];
  pairs: unknown[];
  sheets: unknown[];
};

/** SheetJS also opens zip files (CFB); a .pptx is a zip. */
interface Cfb {
  CFB: { read(d: Uint8Array, o: { type: "array" }): unknown; find(c: unknown, path: string): { content: ArrayLike<number> } | null };
}

/** Requests to the AI at the same time (all sections together). */
const CONCURRENCY = 3;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A slide picture → JPEG base64 (white background, at most 1800 px wide / high). */
async function toJpeg(bytes: Uint8Array, path: string): Promise<string> {
  const type = /\.png$/i.test(path) ? "image/png" : /\.gif$/i.test(path) ? "image/gif" : "image/jpeg";
  const bmp = await createImageBitmap(new Blob([bytes as BlobPart], { type }));
  const k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c.toDataURL("image/jpeg", 0.85).replace(/^data:image\/jpeg;base64,/, "");
}

/**
 * What the AI read per picture, kept in this browser: uploading the same file again only sends the
 * pictures that failed (saves AI quota and time). Key = cheap hash of the JPEG.
 */
const CACHE = "sd-sspptx:";
const picKey = (b64: string) => {
  let h = 2166136261;
  for (let i = 0; i < b64.length; i += 7) h = Math.imul(h ^ b64.charCodeAt(i), 16777619);
  return `${CACHE}${b64.length}:${(h >>> 0).toString(36)}`;
};
const cacheGet = (k: string): unknown => {
  try {
    const v = localStorage.getItem(k);
    return v ? JSON.parse(v) : null;
  } catch {
    return null;
  }
};
const cacheSet = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    // storage full / blocked: just don't cache
  }
};

async function askSection(images: string[], title: string, cover: string, context: string): Promise<unknown> {
  const r = await postJson("/api/samsung-promo/extract", { images, title, cover, context });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `Gagal (HTTP ${r.status})`);
  return j.data;
}

/**
 * The deck (.pptx): every slide picture is read by the AI on its own (small answer = fast, no timeouts),
 * at most CONCURRENCY requests at a time over all sections. The first picture of a section goes first so
 * the others get its sheet names as context; the rest of the section then runs in parallel.
 * A picture that fails is retried once; on "quota / busy" every request pauses (25 s, 50 s, 75 s) and
 * tries again. What still fails becomes a warning.
 */
async function readPptx(f: File, progress: (t: string) => void): Promise<Parsed> {
  const XLSX = (await loadSheetJS()) as unknown as Cfb;
  const cfb = XLSX.CFB.read(new Uint8Array(await f.arrayBuffer()), { type: "array" });
  const entry = (p: string) => XLSX.CFB.find(cfb, `/${p}`) ?? XLSX.CFB.find(cfb, p);
  const zip: ZipLike = {
    text: (p) => {
      const e = entry(p);
      return e ? new TextDecoder().decode(Uint8Array.from(e.content)) : null;
    },
    bytes: (p) => {
      const e = entry(p);
      return e ? Uint8Array.from(e.content) : null;
    },
  };
  const { cover, sections } = pptxSections(pptxSlides(zip));
  if (!sections.length) throw new Error("Tidak ada slide bergambar tabel promo di file ini.");
  const year = Number(cover.match(/\b(20\d{2})\b/)?.[1] ?? new Date().getFullYear());
  const results: AiSection[] = new Array(sections.length);
  const failed: string[] = [];
  // a tiny semaphore: at most CONCURRENCY AI requests at a time
  let active = 0;
  const waiting: Array<() => void> = [];
  const slot = async <T,>(fn: () => Promise<T>): Promise<T> => {
    if (active >= CONCURRENCY) await new Promise<void>((r) => waiting.push(r));
    active++;
    try {
      return await fn();
    } finally {
      active--;
      waiting.shift()?.();
    }
  };
  const total = sections.reduce((a, s) => a + s.images.length, 0);
  let pauseUntil = 0;
  let read = 0;
  const one = async (si: number) => {
    const sec = sections[si];
    const merged: AiSection = { title: sec.title, rows: [], sheets: [], pairs: [] };
    const context = () => (merged.rows.length || merged.sheets.length ? JSON.stringify({ rows: merged.rows.map((r) => [r.product, r.type, r.value, r.code, r.period]), sheets: merged.sheets.map((s) => s.name) }).slice(0, 5000) : "");
    const add = (raw: unknown) => {
      const c = cleanAiSection(raw, sec.title, year);
      merged.rows.push(...c.rows);
      merged.sheets.push(...c.sheets);
      merged.pairs.push(...c.pairs);
    };
    const readPic = async (path: string) => {
      const b = zip.bytes(path);
      if (b) {
        const pic = await toJpeg(b, path);
        const key = picKey(pic);
        const cached = cacheGet(key);
        if (cached) {
          add(cached);
          read++;
          progress(`AI membaca gambar ${read}/${total} (tersimpan dari upload sebelumnya)`);
          return;
        }
        // "kuota habis" / busy (rate limit per minute): everyone waits, then try again — up to 4 tries
        for (let attempt = 1; ; attempt++) {
          try {
            const data = await slot(async () => {
              const wait = pauseUntil - Date.now();
              if (wait > 0) await sleep(wait);
              return askSection([pic], sec.title, cover, context());
            });
            add(data);
            cacheSet(key, data);
            break;
          } catch (e) {
            const msg = (e as Error).message;
            const quota = /kuota|sibuk|429|rate/i.test(msg);
            if (attempt >= (quota ? 4 : 2)) {
              failed.push(`${sec.title}: 1 gambar gagal dibaca (${msg.slice(0, 120)})`);
              break;
            }
            if (quota) {
              pauseUntil = Math.max(pauseUntil, Date.now() + 25_000 * attempt);
              progress(`Kuota AI penuh, menunggu ${25 * attempt} detik lalu lanjut… (gambar ${read}/${total})`);
            } else await sleep(2500);
          }
        }
      }
      read++;
      progress(`AI membaca gambar ${read}/${total} · bagian ${sec.title.replace(/^PROMO\s*/i, "")}`);
    };
    const [first, ...rest] = sec.images;
    if (first) await readPic(first);
    await Promise.all(rest.map(readPic));
    results[si] = merged;
  };
  progress(`AI membaca ${total} gambar dari ${sections.length} bagian promo… (± ${Math.max(1, Math.ceil((total / CONCURRENCY) * 15 / 60))} menit)`);
  await Promise.all(sections.map((_, si) => one(si)));
  const title = f.name.replace(/\.pptx$/i, "");
  const r = assembleSamsungPptx(results.filter(Boolean), { title, source: f.name, cover, year });
  if (!r.programs.length && !r.articles.length) throw new Error(failed[0] ?? "AI tidak menemukan tabel promo di file ini.");
  return { ...r, warnings: [...failed, ...r.warnings] };
}

/**
 * Import the Samsung promo workbook (.xlsx): every sheet is read in the browser, the summary and
 * detail sheets are parsed, and the result replaces the stored promo.
 */
export function SamsungPromoForm({ current }: { current: string | null }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [step, setStep] = useState("");

  const pick = async (f: File | undefined) => {
    setParsed(null);
    setMsg(null);
    if (!f) return;
    setBusy(true);
    try {
      if (/\.pptx$/i.test(f.name)) {
        setParsed(await readPptx(f, setStep));
        return;
      }
      const XLSX = await loadSheetJS();
      const wb = XLSX.read(new Uint8Array(await f.arrayBuffer()), { type: "array" });
      const sheets: SheetGrid[] = wb.SheetNames.map((name) => ({ name, rows: XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null, blankrows: true }) }));
      const title = f.name.replace(/\.xlsx?$/i, "");
      const r = parseSamsungPromo(sheets, { title });
      if (!r.programs.length && !r.articles.length) throw new Error("Tidak ditemukan sheet List Promo Samsung maupun tabel artikel promo.");
      setParsed({ ...r, source: f.name });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
      setStep("");
    }
  };

  const failedPics = parsed?.warnings.filter((w) => /gambar gagal dibaca/.test(w)).length ?? 0;
  const [force, setForce] = useState(false);
  const save = async () => {
    if (!parsed || (failedPics && !force)) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await postJson("/api/samsung-promo", parsed);
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body.error ?? `Gagal (HTTP ${r.status})`);
      setMsg({ ok: true, text: body.message ?? "Tersimpan" });
      setParsed(null);
      if (input.current) input.current.value = "";
      router.refresh();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-500">
        File <b>List Promo Samsung</b>: PowerPoint (.pptx, tabel berupa gambar — dibaca AI) atau Excel lama (sheet List Promo + sheet detail PWP / Trade In / EIP). Menimpa promo tersimpan
        {current ? <> (saat ini: {current})</> : null} · tab APP_SamsungPromo di master sheet. Nilai & kode diambil dari sheet detail.
      </p>
      <label className="relative flex min-h-[84px] cursor-pointer items-center gap-3 rounded-2xl border-2 border-dashed border-slate-300 p-4 dark:border-slate-700">
        <input ref={input} type="file" accept=".pptx,.xlsx,.xls,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" disabled={busy} className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} />
        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-500 dark:bg-slate-800">{busy ? <Loader2 className="size-6 animate-spin" /> : <FileSpreadsheet className="size-6" />}</span>
        <span className="min-w-0 flex-1">
          <span className="block font-bold text-slate-950">{step || "Pilih file promo Samsung (.pptx / .xlsx)"}</span>
          <span className="block text-sm text-slate-500">{busy ? "Jangan tutup halaman ini sampai selesai." : "Semua slide / sheet dibaca otomatis."}</span>
        </span>
      </label>
      {parsed && (
        <div className="sd-log-acct !block text-sm">
          <p className="flex items-center gap-2 font-bold"><CheckCircle2 className="size-4 text-emerald-600" /> {parsed.source}</p>
          <p className="mt-1 text-slate-600">{parsed.programs.length} program di List Promo · {parsed.articles.length} artikel promo · {parsed.pairs.length} barang pasangan PWP · {parsed.sheets.length} sheet detail</p>
          {/\.pptx$/i.test(parsed.source) && <p className="mt-1 text-xs text-slate-500">Dibaca AI dari gambar: cek beberapa kode & nilai di halaman Promo Samsung setelah disimpan.</p>}
          {parsed.warnings.length > 0 && (
            <ul className="mt-2 space-y-1">
              {parsed.warnings.map((w) => <li key={w} className="flex gap-1.5 text-xs text-amber-700"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" />{w}</li>)}
            </ul>
          )}
        </div>
      )}
      {msg && <div className={`alert ${msg.ok ? "ok" : "warn"} small`}>{msg.text}</div>}
      {parsed && failedPics > 0 && (
        <div className="alert warn small">
          <b>{failedPics} gambar gagal dibaca</b> — kalau disimpan sekarang, promo di bagian itu hilang dari SOH & Price List. Upload ulang file yang sama
          (nanti / setelah kuota AI pulih): gambar yang sudah terbaca tidak dibaca ulang, hanya yang gagal.
          <label className="mt-2 flex items-center gap-2"><input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} /> Tetap simpan walau belum lengkap</label>
        </div>
      )}
      {parsed && (
        <button type="button" className="sd-btn primary w-full justify-center !py-3 !text-base" onClick={() => void save()} disabled={busy || (failedPics > 0 && !force)}>
          {busy ? <Loader2 className="size-5 animate-spin" /> : <Upload className="size-5" />} Simpan Promo Samsung
        </button>
      )}
    </div>
  );
}
