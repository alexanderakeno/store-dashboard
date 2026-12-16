"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, FileText, Loader2, Upload } from "lucide-react";
import { itemHeadline } from "@/lib/domain/bankPromo";
import type { BankPromoLetter, PromoCategory } from "@/types/bankPromo";
import { loadSheetJS } from "./ImportRawForm";
import { postJson } from "./postJson";

type Draft = Omit<BankPromoLetter, "updatedAt" | "updatedBy">;

const MAX_FILE = 3_000_000;
const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}`;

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
export function BankPromoForm() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState<"" | "read" | "save">("");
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
        const text = wb.SheetNames.map((name) => {
          const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null, blankrows: true }) as unknown[][];
          return `### ${name}\n${rows.map((r) => r.map((c) => String(c ?? "").trim()).join(" | ").replace(/( \| )+$/, "")).filter((l) => l.replace(/[| ]/g, "")).join("\n")}`;
        }).join("\n\n");
        body = { name: f.name, text: text.slice(0, 190_000) };
      } else {
        const mime = f.type === "application/pdf" || /\.pdf$/i.test(f.name) ? "application/pdf" : f.type;
        body = { name: f.name, mime, data: await toBase64(f) };
      }
      const r = await postJson("/api/bank-promo/extract", body);
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `Gagal (HTTP ${r.status})`);
      setDraft(j.letter as Draft);
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy("");
    }
  };

  const save = async () => {
    if (!draft) return;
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
        Upload <b>program letter</b> apa saja (PDF, foto, atau Excel): promo bank umum, atau promo khusus brand Android / Apple. AI membaca isinya dan memilih
        masuk ke Promo Bank, Promo Android, atau Promo Apple (bisa diganti sebelum disimpan). Upload ulang file dengan nama yang sama akan menimpa versi lama.
      </p>
      <label className="relative flex min-h-[84px] cursor-pointer items-center gap-3 rounded-2xl border-2 border-dashed border-slate-300 p-4 dark:border-slate-700">
        <input ref={input} type="file" accept=".pdf,.xlsx,.xls,image/jpeg,image/png,application/pdf" disabled={!!busy} className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} />
        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-500 dark:bg-slate-800">{busy === "read" ? <Loader2 className="size-6 animate-spin" /> : <FileText className="size-6" />}</span>
        <span className="min-w-0 flex-1">
          <span className="block font-bold text-slate-950">{busy === "read" ? "AI sedang membaca file… (± 30–60 detik)" : "Pilih file program letter"}</span>
          <span className="block text-sm text-slate-500">PDF / JPG / PNG / XLSX, maks. 3 MB.</span>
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
    if (!confirm(`Hapus promo "${title}"?`)) return;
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
