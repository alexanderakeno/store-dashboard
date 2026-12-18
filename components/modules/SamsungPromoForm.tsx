"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Loader2, RotateCcw, Upload } from "lucide-react";
import { parseSamsungPromo, type SheetGrid } from "@/lib/parsers/samsungPromo";
import { assembleSamsungPptx, cleanAiSection, pptxSections, pptxSlides, type AiSection, type ZipLike } from "@/lib/parsers/samsungPptx";
import { loadSheetJS } from "./ImportRawForm";
import { loadPdfJs } from "./pdfText";
import { postJson } from "./postJson";
import { samsungPromoGrids } from "@/lib/domain/samsungPromoExcel";

type XlsxWrite = { utils: { aoa_to_sheet: (r: unknown[][]) => unknown; book_new: () => unknown; book_append_sheet: (b: unknown, s: unknown, n: string) => void }; writeFile: (b: unknown, n: string) => void };

/** The read promo as an Excel file in the importer's format: check / fix it, then upload the .xlsx. */
async function downloadExcel(p: Parsed) {
  const X = (await loadSheetJS()) as unknown as XlsxWrite;
  const wb = X.utils.book_new();
  const title = String((p as { title?: string }).title || p.source.replace(/\.\w+$/, "") || "List Promo Samsung");
  const promo = { ...(p as unknown as Parameters<typeof samsungPromoGrids>[0]), title };
  for (const g of samsungPromoGrids(promo)) X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(g.rows), g.name);
  const year = /\b20\d{2}\b/.test(title) ? "" : ` ${new Date().getFullYear()}`;
  X.writeFile(wb, `${title.replace(/[\\/:*?"<>|]/g, " ")}${year}.xlsx`);
}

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

/** Shared cache on the server (tab APP_AiCache): the same picture read on another device / earlier. */
async function serverGet(keys: string[]): Promise<Record<string, unknown>> {
  if (!keys.length) return {};
  try {
    const r = await postJson("/api/samsung-promo/cache", { get: keys });
    return r.ok ? ((await r.json()).data ?? {}) : {};
  } catch {
    return {};
  }
}
async function serverPut(entries: Record<string, unknown>): Promise<void> {
  const list = Object.entries(entries);
  for (let i = 0; i < list.length; i += 50)
    await postJson("/api/samsung-promo/cache", { put: Object.fromEntries(list.slice(i, i + 50)) }).catch(() => undefined);
}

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
  return readDeck(f, cover, sections, async (path) => {
    const b = zip.bytes(path);
    return b ? toJpeg(b, path) : null;
  }, progress);
}

/** Minimal pdf.js surface used to turn the deck PDF into slides. */
interface PdfDoc {
  numPages: number;
  getPage(n: number): Promise<{
    getTextContent(): Promise<{ items: Array<{ str?: string }> }>;
    getOperatorList(): Promise<{ fnArray: number[] }>;
    getViewport(o: { scale: number }): { width: number; height: number };
    render(o: { canvasContext: CanvasRenderingContext2D; viewport: { width: number; height: number } }): { promise: Promise<void> };
  }>;
}

/**
 * The deck saved as PDF: one page = one slide. A page with pictures is a promo table (its text = the section
 * title, "PROMO …" starts a new section); the page is rendered as one JPEG for the AI, like a slide picture.
 */
async function readPdf(f: File, progress: (t: string) => void): Promise<Parsed> {
  const lib = (await loadPdfJs()) as unknown as { getDocument(s: { data: Uint8Array }): { promise: Promise<PdfDoc> }; OPS: Record<string, number> };
  const doc = await lib.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise;
  const imgOps = new Set([lib.OPS.paintImageXObject, lib.OPS.paintJpegXObject, lib.OPS.paintInlineImageXObject, lib.OPS.paintImageXObjectRepeat].filter((x) => x != null));
  const slides: Array<{ no: number; text: string; images: Array<{ path: string; x: number; y: number; w: number; h: number }> }> = [];
  for (let n = 1; n <= doc.numPages; n++) {
    progress(`Membaca halaman PDF ${n}/${doc.numPages}…`);
    const page = await doc.getPage(n);
    const text = (await page.getTextContent()).items.map((i) => i.str ?? "").join(" ").replace(/\s+/g, " ").trim();
    const ops = await page.getOperatorList();
    const pics = ops.fnArray.some((fn) => imgOps.has(fn));
    slides.push({ no: n, text, images: pics ? [{ path: `page:${n}`, x: 0, y: 0, w: 0, h: 0 }] : [] });
  }
  const { cover, sections } = pptxSections(slides);
  return readDeck(f, cover, sections, async (path) => {
    const page = await doc.getPage(Number(path.slice(5)));
    const v1 = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(3, 1800 / Math.max(v1.width, v1.height)) });
    const c = document.createElement("canvas");
    c.width = Math.round(viewport.width);
    c.height = Math.round(viewport.height);
    const g = c.getContext("2d")!;
    g.fillStyle = "#fff";
    g.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: g, viewport }).promise;
    return c.toDataURL("image/jpeg", 0.85).replace(/^data:image\/jpeg;base64,/, "");
  }, progress);
}

/** Every picture of every section read by the AI (shared by .pptx and .pdf). */
async function readDeck(f: File, cover: string, sections: ReturnType<typeof pptxSections>["sections"], jpegOf: (path: string) => Promise<string | null>, progress: (t: string) => void): Promise<Parsed> {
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
      const pic = pics.get(path) ?? null;
      if (pic) {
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
            push[key] = data;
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
  // every picture first: what any device already read (shared cache) is never sent to the AI again
  const pics = new Map<string, string | null>();
  for (const s of sections)
    for (const path of s.images) {
      progress(`Menyiapkan gambar ${pics.size + 1}/${total}…`);
      pics.set(path, await jpegOf(path));
    }
  const keys = [...new Set([...pics.values()].filter((x): x is string => !!x).map(picKey))];
  const server = await serverGet(keys);
  const push: Record<string, unknown> = {};
  for (const k of keys) {
    if (server[k] != null) {
      if (cacheGet(k) == null) cacheSet(k, server[k]);
    } else {
      const local = cacheGet(k);
      if (local != null) push[k] = local;
    }
  }
  const todo = keys.filter((k) => cacheGet(k) == null).length;
  progress(todo ? `AI membaca ${todo} gambar baru (${keys.length - todo} sudah pernah terbaca)… (± ${Math.max(1, Math.ceil((todo / CONCURRENCY) * 15 / 60))} menit)` : "Semua gambar sudah pernah terbaca — menyusun promo…");
  await Promise.all(sections.map((_, si) => one(si)));
  // one write at the end (parallel writes to the sheet would overwrite each other)
  if (Object.keys(push).length) {
    progress("Menyimpan hasil baca AI ke cache bersama…");
    await serverPut(push);
  }
  const title = f.name.replace(/\.(pptx|pdf)$/i, "");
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

  const last = useRef<File | null>(null);
  const pick = async (f: File | undefined) => {
    last.current = f ?? null;
    setParsed(null);
    setMsg(null);
    if (!f) return;
    setBusy(true);
    try {
      if (/\.pptx$/i.test(f.name)) {
        setParsed(await readPptx(f, setStep));
        return;
      }
      if (/\.pdf$/i.test(f.name)) {
        setParsed(await readPdf(f, setStep));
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
        File <b>List Promo Samsung</b>: PowerPoint (.pptx) atau PDF hasil export PowerPoint (tabel berupa gambar — dibaca AI) atau Excel lama (sheet List Promo + sheet detail PWP / Trade In / EIP). Menimpa promo tersimpan
        {current ? <> (saat ini: {current})</> : null} · tab APP_SamsungPromo di master sheet. Nilai & kode diambil dari sheet detail.
      </p>
      <label className="relative flex min-h-[84px] cursor-pointer items-center gap-3 rounded-2xl border-2 border-dashed border-slate-300 p-4 dark:border-slate-700">
        <input ref={input} type="file" accept=".pptx,.pdf,.xlsx,.xls,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" disabled={busy} className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} />
        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-500 dark:bg-slate-800">{busy ? <Loader2 className="size-6 animate-spin" /> : <FileSpreadsheet className="size-6" />}</span>
        <span className="min-w-0 flex-1">
          <span className="block font-bold text-slate-950">{step || "Pilih file promo Samsung (.pptx / .pdf / .xlsx)"}</span>
          <span className="block text-sm text-slate-500">{busy ? "Jangan tutup halaman ini sampai selesai." : "Semua slide / sheet dibaca otomatis."}</span>
        </span>
      </label>
      {parsed && (
        <div className="sd-log-acct !block text-sm">
          <p className="flex items-center gap-2 font-bold"><CheckCircle2 className="size-4 text-emerald-600" /> {parsed.source}</p>
          <p className="mt-1 text-slate-600">{parsed.programs.length} program di List Promo · {parsed.articles.length} artikel promo · {parsed.pairs.length} barang pasangan PWP · {parsed.sheets.length} sheet detail</p>
          {/\.(pptx|pdf)$/i.test(parsed.source) && <p className="mt-1 text-xs text-slate-500">Dibaca AI dari gambar: cek beberapa kode & nilai di halaman Promo Samsung setelah disimpan.</p>}
          {/\.(pptx|pdf)$/i.test(parsed.source) && (
            <button type="button" className="sd-btn mt-2 !text-xs" onClick={() => void downloadExcel(parsed)}><Download className="size-3.5" /> Unduh Excel hasil baca (cek / edit, lalu upload .xlsx-nya)</button>
          )}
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
          (nanti / setelah kuota AI pulih): gambar yang sudah terbaca (di perangkat mana pun) tidak dibaca ulang, hanya yang gagal.
          <button type="button" className="sd-btn mt-2 w-full justify-center" disabled={busy} onClick={() => void pick(last.current ?? undefined)}><RotateCcw className="size-4" /> Baca ulang yang gagal sekarang</button>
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
