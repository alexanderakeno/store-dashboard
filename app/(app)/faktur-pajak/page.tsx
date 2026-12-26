import { PageIntro } from "@/components/kit";
import { FakturPajakApp } from "@/components/modules/FakturPajakApp";
import { appConfig } from "@/config/app";
import { requireAdminPage } from "@/lib/auth/session";
import { fpDate } from "@/lib/domain/fakturPajak";
import { todayIn } from "@/lib/domain/period";
import { aiProvider } from "@/lib/pettyCash";
import { OWNER_SIGNER } from "@/lib/assets/ownerSignature";

export default async function FakturPajakPage() {
  await requireAdminPage();
  const c = appConfig();
  return (
    <div className="sd-content">
      <PageIntro eyebrow={`${c.storeCode || "STORE"} • Administrasi`} title="Faktur Pajak" desc="Upload kartu NPWP + struk → data dibaca otomatis → PDF form permintaan faktur pajak + lampiran, ukuran di bawah 2 MB." />
      <FakturPajakApp storeCode={c.storeCode || "STORE"} today={fpDate(todayIn(c.timeZone))} ai={aiProvider() !== null} signer={OWNER_SIGNER} />
    </div>
  );
}
