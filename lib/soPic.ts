import "server-only";
import { records } from "@/lib/records";
import { getPicAcc } from "@/lib/picAcc";
import { soBrands, type SoBrand } from "@/lib/domain/soForm";
import { addNewBrands, parseSoPic, resolvePics, type SoPicConfig } from "@/lib/domain/soPic";
import { dataSource } from "@/lib/repositories";
import { invalidate } from "@/lib/cache";
import type { AccRow } from "@/lib/domain/accPrice";

/** The PIC setup is one app record (kind "so-pic", fixed date, key "config"). */
export const SO_PIC_DATE = "2000-01-01";

export async function getSoPic(): Promise<SoPicConfig> {
  const rows = await records("so-pic", SO_PIC_DATE);
  return parseSoPic(rows.find((r) => r.key === "config")?.data?.json ?? "");
}

/**
 * After a new SOH: brands that are in stock but have no PIC yet are given one (PIC with the fewest pcs first)
 * and SAVED, so they stay with that PIC on later uploads. Returns the new brand → PIC pairs.
 */
export async function assignNewBrands(rows: AccRow[], by: string): Promise<Record<string, string>> {
  const cfg = await getSoPic();
  if (!cfg.staff.length || !Object.keys(cfg.brands).length) return {};
  const fresh = addNewBrands(soBrands(rows, null), cfg.staff, cfg.brands);
  if (!Object.keys(fresh).length) return fresh;
  const next: SoPicConfig = { staff: cfg.staff, brands: { ...cfg.brands, ...fresh } };
  await dataSource().saveRecords("so-pic", SO_PIC_DATE, [{ key: "config", data: { json: JSON.stringify(next) } }], by);
  invalidate("records:");
  return fresh;
}

/** Brands in stock with their PIC: the app's PIC setup, else tab `PIC ACC` of this month's file. */
export async function soBrandsWithPic(rows: AccRow[], month: string): Promise<{ brands: SoBrand[]; cfg: SoPicConfig }> {
  const [cfg, sheet] = await Promise.all([getSoPic(), getPicAcc(month)]);
  const pics = resolvePics(soBrands(rows, null), cfg, sheet);
  return { brands: soBrands(rows, pics), cfg };
}
