"use client";
import { useCallback, useEffect, useState } from "react";
import { Check, Copy, Loader2, MessageCircle, Plus, Sparkles, Trash2, X } from "lucide-react";
import { Panel } from "@/components/kit";
import { postJson } from "./postJson";
import { PLATFORMS, PLATFORM_LABEL, STATUS_LABEL, type BotReply, type ContentItem, type ContentStatus, type FaqItem, type Platform } from "@/lib/domain/agency";

interface Summary { pending: number; approved: number; posted: number; rejected: number; faq: number; wa: { month: string; sent: number; limit: number } | null; waReady: boolean; ai: boolean }
type Tab = "konten" | "chatbot" | "status";
const BADGE: Record<ContentStatus, string> = { draf: "amber", disetujui: "green", ditolak: "red", diposting: "blue" };

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const r = await postJson("/api/agency", body);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `Gagal (HTTP ${r.status})`);
  return j as T;
}

/** Markas AI agency, mode Rp0: content drafts → approval, FAQ chatbot, and what is (not yet) connected. */
export function AgencyPanel() {
  const [tab, setTab] = useState<Tab>("konten");
  const [content, setContent] = useState<ContentItem[]>([]);
  const [faq, setFaq] = useState<FaqItem[]>([]);
  const [sum, setSum] = useState<Summary | null>(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/agency", { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      setContent(j.content);
      setFaq(j.faq);
      setSum(j.summary);
      setErr("");
      // the 3D scene listens for this to update the agents' counters
      document.querySelector<HTMLIFrameElement>("iframe[data-markas]")?.contentWindow?.postMessage({ type: "agency", summary: j.summary }, location.origin);
    } catch (e) {
      setErr((e as Error).message);
    }
    setLoading(false);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  return (
    <Panel title="Agency AI · mode Rp0" desc="Agent konten membuat draf, kamu yang menyetujui. Chatbot menjawab dari FAQ tanpa AI. Semua tersimpan di master sheet (APP_Records).">
      <div className="sd-tabs mb-4" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }} role="tablist">
        {(["konten", "chatbot", "status"] as Tab[]).map((t) => (
          <button key={t} type="button" role="tab" className="sd-tab" aria-selected={tab === t} onClick={() => setTab(t)}>
            {t === "konten" ? `Konten${sum?.pending ? ` (${sum.pending})` : ""}` : t === "chatbot" ? "Chatbot FAQ" : "Status & biaya"}
          </button>
        ))}
      </div>
      {err && <p className="mb-3 text-sm font-semibold text-rose-600">{err}</p>}
      {loading ? (
        <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Memuat…</p>
      ) : tab === "konten" ? (
        <ContentTab items={content} ai={!!sum?.ai} onChange={load} />
      ) : tab === "chatbot" ? (
        <ChatbotTab faq={faq} onSaved={(f) => { setFaq(f); load(); }} />
      ) : (
        <StatusTab sum={sum} />
      )}
    </Panel>
  );
}

function ContentTab({ items, ai, onChange }: { items: ContentItem[]; ai: boolean; onChange: () => void }) {
  const [topic, setTopic] = useState("");
  const [extra, setExtra] = useState("");
  const [plats, setPlats] = useState<Platform[]>([...PLATFORMS]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [filter, setFilter] = useState<ContentStatus | "semua">("draf");
  const shown = items.filter((x) => filter === "semua" || x.status === filter);

  return (
    <div className="space-y-4">
      <form
        className="grid gap-3 rounded-2xl border border-slate-200 p-3 dark:border-slate-700"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setMsg("");
          try {
            const r = await call<{ items: ContentItem[]; ai: boolean; warning?: string }>({ action: "draft", topic, platforms: plats, extra });
            setMsg(r.warning ?? `${r.items.length} draf dibuat ${r.ai ? "oleh AI gratis" : "dari template"}. Cek lalu setujui.`);
            setTopic("");
            setExtra("");
            setFilter("draf");
            onChange();
          } catch (e2) {
            setMsg((e2 as Error).message);
          }
          setBusy(false);
        }}
      >
        <div>
          <label className="sd-label" htmlFor="ag-topic">Topik konten</label>
          <input id="ag-topic" className="sd-input" value={topic} maxLength={160} onChange={(e) => setTopic(e.target.value)} placeholder="mis. iPhone 18 Pro Max warna Burgundy sudah ready" />
        </div>
        <div>
          <label className="sd-label" htmlFor="ag-extra">Catatan (opsional)</label>
          <input id="ag-extra" className="sd-input" value={extra} maxLength={300} onChange={(e) => setExtra(e.target.value)} placeholder="mis. target anak muda, sebut promo cicilan 0%" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {PLATFORMS.map((p) => (
            <button key={p} type="button" className="sd-pill" aria-current={plats.includes(p)} onClick={() => setPlats((s) => (s.includes(p) ? s.filter((x) => x !== p) : [...s, p]))}>
              {PLATFORM_LABEL[p]}
            </button>
          ))}
          <button type="submit" className="sd-btn ml-auto" disabled={busy || !topic.trim() || !plats.length}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} Buat draf
          </button>
        </div>
        <p className="text-xs text-slate-500">
          {ai ? "Ditulis Gemini kuota gratis. Hanya topik ini yang dikirim, tanpa data penjualan atau pelanggan." : "GEMINI_API_KEY belum ada: draf dibuat dari template (tetap Rp0)."}
        </p>
        {msg && <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">{msg}</p>}
      </form>

      <div className="flex flex-wrap gap-2">
        {(["draf", "disetujui", "diposting", "ditolak", "semua"] as const).map((f) => (
          <button key={f} type="button" className="sd-pill" aria-current={filter === f} onClick={() => setFilter(f)}>
            {f === "semua" ? "Semua" : STATUS_LABEL[f]} ({f === "semua" ? items.length : items.filter((x) => x.status === f).length})
          </button>
        ))}
      </div>
      {!shown.length && <p className="text-sm text-slate-500">Belum ada konten di sini.</p>}
      <div className="grid gap-3 md:grid-cols-2">
        {shown.map((x) => (
          <ContentCard key={`${x.date}-${x.id}`} item={x} onChange={onChange} />
        ))}
      </div>
    </div>
  );
}

function ContentCard({ item, onChange }: { item: ContentItem; onChange: () => void }) {
  const [edit, setEdit] = useState(false);
  const [caption, setCaption] = useState(item.caption);
  const [script, setScript] = useState(item.script);
  const [hashtags, setHashtags] = useState(item.hashtags);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [note, alertInline] = useState("");
  const act = async (patch: Record<string, unknown>) => {
    setBusy(true);
    try {
      await call({ action: "update", id: item.id, date: item.date, patch });
      setEdit(false);
      onChange();
    } catch (e) {
      alertInline((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <div className="rounded-2xl border border-slate-200 p-3 dark:border-slate-700">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="sd-badge slate">{PLATFORM_LABEL[item.platform]}</span>
        <span className={`sd-badge ${BADGE[item.status]}`}>{STATUS_LABEL[item.status]}</span>
        <span className="text-xs text-slate-500">{item.date} · {item.by === "gemini" ? "AI gratis" : "template"}</span>
      </div>
      <p className="mb-2 text-sm font-semibold">{item.topic}</p>
      {edit ? (
        <div className="grid gap-2">
          <textarea className="sd-input" rows={5} value={caption} maxLength={2200} onChange={(e) => setCaption(e.target.value)} aria-label="Caption" />
          <textarea className="sd-input" rows={4} value={script} maxLength={2000} onChange={(e) => setScript(e.target.value)} aria-label="Naskah video" />
          <input className="sd-input" value={hashtags} maxLength={300} onChange={(e) => setHashtags(e.target.value)} aria-label="Hashtag" />
        </div>
      ) : (
        <>
          <p className="whitespace-pre-line text-sm">{item.caption}</p>
          {item.script && <p className="mt-2 whitespace-pre-line rounded-xl bg-slate-50 p-2 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">{item.script}</p>}
          {item.hashtags && <p className="mt-2 text-xs text-blue-600">{item.hashtags}</p>}
        </>
      )}
      {note && <p className="mt-2 text-xs font-semibold text-rose-600">{note}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {edit ? (
          <>
            <button type="button" className="sd-btn" disabled={busy} onClick={() => act({ caption, script, hashtags })}><Check className="h-4 w-4" /> Simpan</button>
            <button type="button" className="sd-pill" onClick={() => setEdit(false)}><X className="h-4 w-4" /> Batal</button>
          </>
        ) : (
          <>
            {item.status === "draf" && (
              <>
                <button type="button" className="sd-btn" disabled={busy} onClick={() => act({ status: "disetujui" })}><Check className="h-4 w-4" /> Setujui</button>
                <button type="button" className="sd-pill" disabled={busy} onClick={() => setEdit(true)}>Ubah</button>
                <button type="button" className="sd-pill" disabled={busy} onClick={() => act({ status: "ditolak" })}><X className="h-4 w-4" /> Tolak</button>
              </>
            )}
            {item.status === "disetujui" && (
              <>
                <button
                  type="button"
                  className="sd-pill"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(`${item.caption}\n\n${item.hashtags}`.trim());
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    } catch {
                      alertInline("Tidak bisa menyalin otomatis, salin manual dari teks di atas.");
                    }
                  }}
                >
                  <Copy className="h-4 w-4" /> {copied ? "Tersalin" : "Salin caption"}
                </button>
                <button type="button" className="sd-btn" disabled={busy} onClick={() => act({ status: "diposting" })}>Tandai sudah diposting</button>
              </>
            )}
            {item.status === "ditolak" && <button type="button" className="sd-pill" disabled={busy} onClick={() => act({ status: "draf" })}>Kembalikan ke draf</button>}
            <button
              type="button"
              className="sd-pill ml-auto"
              aria-label="Hapus draf"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await call({ action: "delete", id: item.id, date: item.date });
                  onChange();
                } catch (e) {
                  alertInline((e as Error).message);
                }
                setBusy(false);
              }}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}

const STARTER: Array<Pick<FaqItem, "keywords" | "answer">> = [
  { keywords: "jam buka, buka jam, tutup jam, jam operasional", answer: "Toko buka setiap hari sesuai jam operasional mal. Silakan mampir ya!" },
  { keywords: "alamat, lokasi, dimana, di mana", answer: "Kami ada di lokasi toko yang tertera di profil. Boleh langsung datang atau tanya stok dulu lewat chat ini." },
  { keywords: "stok, ready, tersedia, ada warna", answer: "Untuk cek stok terbaru, sebutkan tipe, kapasitas, dan warnanya ya. Staf kami akan konfirmasi." },
];

function ChatbotTab({ faq, onSaved }: { faq: FaqItem[]; onSaved: (f: FaqItem[]) => void }) {
  const [rows, setRows] = useState<Array<Partial<FaqItem>>>(faq.length ? faq : STARTER.map((s) => ({ ...s, active: true })));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [test, setTest] = useState("");
  const [reply, setReply] = useState<BotReply | null>(null);
  const set = (i: number, patch: Partial<FaqItem>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600 dark:text-slate-300">
        Chatbot hanya menjawab dari daftar ini, tanpa AI. Kata seperti bayar, transfer, nego, komplain, atau mau beli langsung diserahkan ke staf.
      </p>
      <div className="grid gap-3">
        {rows.map((r, i) => (
          <div key={r.id ?? `new-${i}`} className="grid gap-2 rounded-2xl border border-slate-200 p-3 dark:border-slate-700 md:grid-cols-[1fr_2fr_auto]">
            <input className="sd-input" value={r.keywords ?? ""} maxLength={300} onChange={(e) => set(i, { keywords: e.target.value })} placeholder="kata kunci, pisahkan koma" aria-label="Kata kunci" />
            <textarea className="sd-input" rows={2} value={r.answer ?? ""} maxLength={1000} onChange={(e) => set(i, { answer: e.target.value })} placeholder="jawaban" aria-label="Jawaban" />
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={r.active !== false} onChange={(e) => set(i, { active: e.target.checked })} /> aktif</label>
              <button type="button" className="sd-pill" aria-label="Hapus FAQ" onClick={() => setRows((x) => x.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></button>
            </div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="sd-pill" onClick={() => setRows((r) => [...r, { keywords: "", answer: "", active: true }])}><Plus className="h-4 w-4" /> Tambah FAQ</button>
        <button
          type="button"
          className="sd-btn"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setMsg("");
            try {
              const r = await call<{ faq: FaqItem[] }>({ action: "faq", items: rows });
              setRows(r.faq);
              onSaved(r.faq);
              setMsg(`${r.faq.length} FAQ tersimpan.`);
            } catch (e) {
              setMsg((e as Error).message);
            }
            setBusy(false);
          }}
        >
          <Check className="h-4 w-4" /> Simpan FAQ
        </button>
        {msg && <span className="self-center text-sm font-semibold">{msg}</span>}
      </div>
      <form
        className="grid gap-2 rounded-2xl border border-slate-200 p-3 dark:border-slate-700"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            setReply(await call<BotReply>({ action: "test", message: test }));
          } catch (e2) {
            setReply({ reply: (e2 as Error).message, handover: false, reason: "", matched: null });
          }
        }}
      >
        <label className="sd-label" htmlFor="ag-test">Coba sebagai pelanggan (pakai FAQ yang sudah disimpan)</label>
        <div className="flex gap-2">
          <input id="ag-test" className="sd-input" value={test} maxLength={1000} onChange={(e) => setTest(e.target.value)} placeholder="mis. kak iPhone 18 ready warna apa aja?" />
          <button type="submit" className="sd-btn" disabled={!test.trim()}><MessageCircle className="h-4 w-4" /> Kirim</button>
        </div>
        {reply && (
          <div className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800">
            <p className="whitespace-pre-line">{reply.reply}</p>
            <p className="mt-1 text-xs text-slate-500">{reply.handover ? `Diserahkan ke staf: ${reply.reason}` : reply.reason}</p>
          </div>
        )}
      </form>
    </div>
  );
}

function StatusTab({ sum }: { sum: Summary | null }) {
  const rows: Array<[string, string, boolean]> = [
    ["Otak agent konten", sum?.ai ? "Gemini kuota gratis (GEMINI_API_KEY)" : "Template, tanpa AI", true],
    ["Chatbot", "FAQ tanpa AI, Rp0", true],
    ["WhatsApp bot", sum?.waReady ? `Aktif · ${sum.wa?.sent ?? 0} dari ${sum.wa?.limit ?? 1000} balasan gratis bulan ini` : "Belum tersambung: isi WA_TOKEN, WA_PHONE_ID, WA_VERIFY_TOKEN, WA_APP_SECRET", !!sum?.waReady],
    ["Posting Instagram / TikTok / YouTube", "Manual: salin caption yang disetujui. Posting otomatis menyusul setelah akun API disambungkan", false],
    ["Data", "Master sheet, tab APP_Records (hanya akun pemilik)", true],
  ];
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600 dark:text-slate-300">Biaya bulan ini: <b>Rp0</b>. Bot WhatsApp berhenti sendiri di batas balasan gratis, lalu chat diserahkan ke kamu.</p>
      <div className="sd-table-wrap">
        <table className="sd-table">
          <tbody>
            {rows.map(([k, v, ok]) => (
              <tr key={k}>
                <td className="font-semibold">{k}</td>
                <td>{v}</td>
                <td><span className={`sd-badge ${ok ? "green" : "amber"}`}>{ok ? "Jalan" : "Belum"}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">Akun media sosial dan nomor WhatsApp toko adalah milik perusahaan. Sambungkan hanya setelah ada izin.</p>
    </div>
  );
}
