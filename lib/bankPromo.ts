import "server-only";
import { cached, shared } from "@/lib/cache";
import { dataSource } from "@/lib/repositories";
import type { BankPromo } from "@/types/bankPromo";

/** Changes only on import / delete (which expires the "bankpromo" tag). */
const TTL_SEC = 60;

/** Cached read of the stored program letters; a failed read THROWS. */
export async function getBankPromo(): Promise<BankPromo> {
  const { value } = await cached("bankpromo:latest", TTL_SEC * 1000, () => shared(["bankpromo", "latest"], ["bankpromo"], TTL_SEC, () => dataSource().getBankPromo()));
  const all = (value ?? (await dataSource().getBankPromo())).letters;
  return {
    letters: all.filter((l) => !l.deletedAt),
    trash: all.filter((l) => l.deletedAt && l.raw == null).sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt))),
  };
}
