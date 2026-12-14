import "server-only";
import { dataSource } from "@/lib/repositories";

/** Display names for device codes in the access log (APP_Records kind "device-alias"; one row per code). */
export const DEVICE_ALIAS_DATE = "2000-01-01";

export async function deviceAliases(): Promise<Record<string, string>> {
  const rows = await dataSource().listRecords("device-alias", DEVICE_ALIAS_DATE).catch(() => []);
  const out: Record<string, string> = {};
  for (const r of rows) {
    const name = String((r.data as { name?: unknown }).name ?? "").trim();
    if (/^[A-Z2-9]{8}$/.test(r.key) && name) out[r.key] = name;
  }
  return out;
}
