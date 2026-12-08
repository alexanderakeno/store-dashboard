import "server-only";
import { getMonthSnapshot } from "@/lib/services/dashboard";

/** PIC per accessories brand from tab `PIC ACC` of this month's file (brand upper case → staff) — optional. */
export async function getPicAcc(month: string): Promise<Record<string, string> | null> {
  try {
    return (await getMonthSnapshot(month)).extras.picAcc ?? null;
  } catch {
    return null;
  }
}
