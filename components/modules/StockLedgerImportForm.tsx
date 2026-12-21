"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, FileText, Loader2, Upload, X } from "lucide-react";
import { parseStockLedgerPdf, type StockLedgerParse } from "@/lib/parsers/stockLedger";
import { readPdfTexts } from "./pdfText";
import { postJson } from "./postJson";

const dmy = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "?");

/** Rows split into parts of at most ~max rows, never splitting one article. */
function chunkByArticle<T extends { article: string }>(rows: T[], max: number): T[][] {
  const by = new Map<string, T[]>();
  for (const r of rows) (by.get(r.article) ?? by.set(r.article, []).get(r.article)!).push(r);
  const out: T[][] = [];
  let cur: T[] = [];
  for (const g of by.values()) {
    if (cur.length && cur.length + g.length > max) {
      out.push(cur);
      cur = [];
    }
    cur.push(...g);
  }
  if (cur.length) out.push(cur);
  return out;
}

type Read = { file: File; parse: StockLedgerParse };

/**
 * Stock Ledger Report PDF(s) from the store system — all articles or one brand per file. Each file
 * replaces the stored rows of its period for the articles it lists.
 */
export function StockLedgerImportForm({ current }: { current: { from: string | null; to: string | null; rows: number } | null }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<Read[]>([]);
  const [state, setState] = useState<"idle" | "reading" | "busy" | "ok" | "error">("idle");
  const [msg, setMsg] = useState("");

  const pick = async (list: FileList | null) => {
    setFiles([]);
    setMsg("");
    if (!list?.length) return setState("idle");
    setState("reading");
    try {
      const out: Read[] = [];
      for (const f of [...list]) {
        const parse = parseStockLedgerPdf(await readPdfTexts(f));
        if (!parse.rows.length) throw new Error(`${f.name}: ${parse.warnings[0] ?? "tidak ada baris terbaca"}`);
        out.push({ file: f, parse });
      }
      setFiles(out);
      setState("idle");
    } catch (e) {
      setMsg((e as Error).message);
      setState("error");
    }
  };
  const clear = () => {
    setFiles([]);
    setState("idle");
    setMsg("");
    if (input.current) input.current.value = "";
  };

  const run = async () => {
    if (!files.length) return;
    setState("busy");
    const done: string[] = [];
    try {
      for (const { file, parse } of files) {
        // big reports go in parts of whole articles (each part replaces only its own articles)
        const parts = chunkByArticle(parse.rows, 2500);
        let last = "";
        for (let i = 0; i < parts.length; i++) {
          setMsg(`Menyimpan ${file.name}${parts.length > 1 ? ` (bagian ${i + 1}/${parts.length})` : ""}…`);
          const r = await postJson("/api/stock-ledger", { from: parse.from, to: parse.to, source: file.name, rows: parts[i] });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(`${file.name}: ${j.error ?? `gagal (HTTP ${r.status})`}`);
          last = j.message ?? "tersimpan";
        }
        done.push(`${file.name}: ${parse.rows.length} baris · ${new Set(parse.rows.map((r) => r.article)).size} artikel${parts.length > 1 ? ` (${parts.length} bagian)` : ""} · ${last.split(" · ").pop()}`);
      }
      setMsg(done.join("\n"));
      setState("ok");
      setFiles([]);
      if (input.current) input.current.value = "";
      router.refresh();
    } catch (e) {
      setMsg([...done, (e as Error).message].join("\n"));
      setState("error");
    }
  };

  const busy = state === "busy";
  const total = files.reduce((a, f) => a + f.parse.rows.length, 0);

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-500">
        PDF <b className="text-slate-700 dark:text-slate-200">Stock Ledger Report</b> dari sistem toko — semua artikel atau per brand, boleh beberapa file sekaligus. Data periode yang sama untuk artikel yang sama ditimpa
        {current ? <> · tersimpan {current.rows.toLocaleString("id-ID")} baris ({dmy(current.from)} – {dmy(current.to)})</> : null} · tab <b>APP_StockLedger</b>
      </p>
      <div className={`relative rounded-2xl border-2 border-dashed p-4 ${state === "error" && !files.length ? "border-rose-400 bg-rose-50/60 dark:bg-rose-950/20" : files.length ? "border-emerald-400 bg-emerald-50/60 dark:bg-emerald-950/20" : "border-slate-300 dark:border-slate-700"}`}>
        <label className="flex min-h-[72px] cursor-pointer items-center gap-3">
          <input ref={input} type="file" multiple accept=".pdf,application/pdf" className="sr-only" disabled={busy} onChange={(e) => void pick(e.target.files)} />
          <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-500 dark:bg-slate-800">{state === "reading" ? <Loader2 className="size-6 animate-spin" /> : <FileText className="size-6" />}</span>
          <span className="min-w-0 flex-1">
            <span className="block font-bold text-slate-950">Stock Ledger Report (PDF)</span>
            {!files.length && <span className="block text-sm text-slate-500">{state === "reading" ? "Membaca…" : "Ketuk untuk pilih file .pdf"}</span>}
            {files.map(({ file, parse }) => (
              <span key={file.name} className="block truncate text-sm text-emerald-700 dark:text-emerald-400">
                {file.name} · {parse.rows.length} baris · {new Set(parse.rows.map((r) => r.article)).size} artikel · {dmy(parse.from)} – {dmy(parse.to)}
              </span>
            ))}
          </span>
        </label>
        {files.length > 0 && !busy && (
          <button type="button" onClick={clear} className="absolute top-2 right-2 grid size-8 place-items-center rounded-full text-slate-500 hover:bg-slate-200/70" aria-label="Hapus file">
            <X className="size-4" />
          </button>
        )}
      </div>
      {files.flatMap(({ file, parse }) => parse.warnings.slice(0, 5).map((w) => (
        <p key={file.name + w} className="flex items-center gap-2 text-xs font-semibold text-amber-700 dark:text-amber-300"><AlertTriangle className="size-3.5 shrink-0" /> {file.name}: {w}</p>
      )))}
      <button type="button" className="sd-btn primary w-full justify-center !py-3 !text-base" onClick={run} disabled={!files.length || busy}>
        {busy ? <Loader2 className="size-5 animate-spin" /> : <Upload className="size-5" />}
        {busy ? "Menyimpan…" : `Simpan Stock Ledger${total ? ` (${total.toLocaleString("id-ID")} baris)` : ""}`}
      </button>
      {state === "ok" && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200" role="status">
          <p className="flex items-center gap-2 font-bold"><CheckCircle2 className="size-4" /> Stock ledger tersimpan</p>
          <p className="whitespace-pre-wrap">{msg}</p>
        </div>
      )}
      {state === "error" && (
        <div className="flex gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200" role="alert">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span className="whitespace-pre-wrap">{msg}</span>
        </div>
      )}
      {busy && <p className="text-xs text-slate-500">{msg}</p>}
    </div>
  );
}
