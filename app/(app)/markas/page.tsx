import { appConfig } from "@/config/app";
import { PageIntro } from "@/components/kit";
import { requireOwnerPage } from "@/lib/auth/session";
import { AgencyPanel } from "@/components/modules/AgencyPanel";

/**
 * Markas AI — 3D mockup of the AI-agent team (boss room upstairs, store + office + stockroom, garden business).
 * The scene is a static page in /public/markas (behind the same login gate); store identity comes from env.
 * Owner only (ADMIN_NIK): hidden from the menu for everyone else, page and scene file redirect to /home.
 * Below it the agency panel (mode Rp0, /api/agency): content drafts → owner approval, FAQ chatbot, WhatsApp webhook at /api/agency/wa.
 * The store agents read /api/markas (owner-only, read-only brief of the dashboard data); Inn & Props is still a simulation.
 */
export default async function MarkasPage() {
  await requireOwnerPage();
  const cfg = appConfig();
  const qs = new URLSearchParams({ code: cfg.storeCode, store: cfg.storeName || cfg.appName, loc: cfg.storeLocation }).toString();
  return (
    <div className="sd-content">
      <PageIntro
        eyebrow={`${cfg.storeCode || "STORE"} • Markas AI`}
        title="Markas AI 3D"
        desc="Tim AI agent: ruang boss di atas, toko dengan kantor & stockroom, dan kebun Inn & Props. Agent toko membaca data asli dashboard (read-only); Inn & Props masih simulasi."
      />
      <iframe
        data-markas=""
        src={`/markas/index.html?${qs}`}
        title="Markas AI 3D"
        className="w-full rounded-3xl border border-slate-200 bg-white dark:border-slate-700"
        style={{ height: "calc(100dvh - 180px)", minHeight: 640 }}
      />
      <div className="mt-4">
        <AgencyPanel />
      </div>
    </div>
  );
}
