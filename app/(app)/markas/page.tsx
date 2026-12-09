import { appConfig } from "@/config/app";
import { PageIntro } from "@/components/kit";
import { requireSession } from "@/lib/auth/session";

/**
 * Markas AI — 3D mockup of the AI-agent team (boss room upstairs, store + office + stockroom, garden business).
 * The scene is a static page in /public/markas (behind the same login gate); store identity comes from env.
 * Simulation only: it reads no sales or stock data.
 */
export default async function MarkasPage() {
  await requireSession();
  const cfg = appConfig();
  const qs = new URLSearchParams({ code: cfg.storeCode, store: cfg.storeName || cfg.appName, loc: cfg.storeLocation }).toString();
  return (
    <div className="sd-content">
      <PageIntro
        eyebrow={`${cfg.storeCode || "STORE"} • Markas AI`}
        title="Markas AI 3D"
        desc="Mockup tim AI agent: ruang boss di atas, toko dengan kantor & stockroom, dan kebun Inn & Props. Masih simulasi, belum membaca data."
      />
      <iframe
        src={`/markas/index.html?${qs}`}
        title="Markas AI 3D"
        className="w-full rounded-3xl border border-slate-200 bg-white dark:border-slate-700"
        style={{ height: "calc(100dvh - 180px)", minHeight: 640 }}
      />
    </div>
  );
}
