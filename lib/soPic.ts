import "server-only";
import { records } from "@/lib/records";
import { getPicAcc } from "@/lib/picAcc";
import { soBrands, type SoBrand } from "@/lib/domain/soForm";
import { parseSoPic, resolvePics, type SoPicConfig } from "@/lib/domain/soPic";
import type { AccRow } from "@/lib/domain/accPrice";

/** The PIC setup is one app record (kind "so-pic", fixed date, key "config"). */
export const SO_PIC_DATE = "2000-01-01";

export async function getSoPic(): Promise<SoPicConfig> {
  const rows = await records("so-pic", SO_PIC_DATE);
  return parseSoPic(rows.find((r) => r.key === "config")?.data?.json ?? "");
}

/** Brands in stock with their PIC: the app's PIC setup, else tab `PIC ACC` of this month's file. */
export async function soBrandsWithPic(rows: AccRow[], month: string): Promise<{ brands: SoBrand[]; cfg: SoPicConfig }> {
  const [cfg, sheet] = await Promise.all([getSoPic(), getPicAcc(month)]);
  const pics = resolvePics(soBrands(rows, null), cfg, sheet);
  return { brands: soBrands(rows, pics), cfg };
}
