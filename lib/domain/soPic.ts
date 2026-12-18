/**
 * PIC per accessories brand for the stock opname: 1 brand = 1 PIC, one PIC can hold several brands,
 * split so every PIC counts about the same (pcs and articles weigh equally). Pure.
 */
import { brandKey, type SoBrand } from "./soForm";

export interface SoPicConfig {
  /** PIC names (full names), in display order. */
  staff: string[];
  /** Brand (upper case) → PIC name, as saved by the admin. */
  brands: Record<string, string>;
}

export const EMPTY_SO_PIC: SoPicConfig = { staff: [], brands: {} };

/** Workload of a brand: its share of all pcs + its share of all articles. */
function weigher(brands: SoBrand[]) {
  const ta = brands.reduce((a, b) => a + b.articles, 0) || 1;
  const tq = brands.reduce((a, b) => a + b.qty, 0) || 1;
  return (b: SoBrand) => b.qty / tq + b.articles / ta;
}

/**
 * Even split: heaviest brand first to the lightest PIC, then single moves / swaps while they make
 * the loads more even. `fixed` brands keep their PIC (a manual choice) and count toward its load.
 */
export function balanceBrands(brands: SoBrand[], staff: string[], fixed: Record<string, string> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  if (!staff.length) return out;
  const w = weigher(brands);
  const load = new Map(staff.map((s) => [s, 0]));
  const own = new Map<string, SoBrand[]>(staff.map((s) => [s, []]));
  for (const b of brands) {
    const k = brandKey(b.brand);
    const f = fixed[k];
    if (f && load.has(f)) {
      out[k] = f;
      load.set(f, load.get(f)! + w(b));
    }
  }
  const free = brands.filter((b) => !out[brandKey(b.brand)]).sort((a, b) => w(b) - w(a) || a.brand.localeCompare(b.brand));
  const lightest = () => staff.reduce((m, s) => (load.get(s)! < load.get(m)! - 1e-12 ? s : m), staff[0]);
  for (const b of free) {
    const s = lightest();
    out[brandKey(b.brand)] = s;
    own.get(s)!.push(b);
    load.set(s, load.get(s)! + w(b));
  }
  // local improvement over the free brands only
  const sq = (x: number) => x * x;
  for (let guard = 0, improved = true; improved && guard < 200; guard++) {
    improved = false;
    for (const s1 of staff)
      for (const s2 of staff) {
        if (s1 === s2) continue;
        const l1 = load.get(s1)!;
        const l2 = load.get(s2)!;
        for (const b of [...own.get(s1)!]) {
          const d = w(b);
          if (sq(l1 - d) + sq(l2 + d) < sq(l1) + sq(l2) - 1e-12) {
            own.set(s1, own.get(s1)!.filter((x) => x !== b));
            own.get(s2)!.push(b);
            load.set(s1, l1 - d);
            load.set(s2, l2 + d);
            out[brandKey(b.brand)] = s2;
            improved = true;
            break;
          }
        }
        if (improved) break;
        for (const b of own.get(s1)!)
          for (const c of own.get(s2)!) {
            const d = w(b) - w(c);
            if (d > 0 && sq(l1 - d) + sq(l2 + d) < sq(l1) + sq(l2) - 1e-12) {
              own.set(s1, [...own.get(s1)!.filter((x) => x !== b), c]);
              own.set(s2, [...own.get(s2)!.filter((x) => x !== c), b]);
              load.set(s1, l1 - d);
              load.set(s2, l2 + d);
              out[brandKey(b.brand)] = s2;
              out[brandKey(c.brand)] = s1;
              improved = true;
              break;
            }
          }
        if (improved) break;
      }
  }
  return out;
}

/**
 * PIC of every brand in stock: the saved choice when its PIC is still in the list, otherwise
 * (a new brand / a removed PIC) the lightest PIC given the saved ones.
 */
export function resolvePics(brands: SoBrand[], cfg: SoPicConfig | null | undefined, fallback?: Record<string, string> | null): Record<string, string> {
  if (!cfg?.staff.length) return { ...(fallback ?? {}) };
  const staff = new Set(cfg.staff);
  const fixed: Record<string, string> = {};
  for (const [k, v] of Object.entries(cfg.brands)) if (staff.has(v)) fixed[k] = v;
  // nothing saved yet: an even split of everything
  if (!Object.keys(fixed).length) return balanceBrands(brands, cfg.staff, fixed);
  return { ...fixed, ...addNewBrands(brands, cfg.staff, fixed) };
}

/**
 * New brands (in stock, no PIC yet): each goes to the PIC with the FEWEST pcs to count at that moment —
 * smallest new brand first, so the PIC loads stay close. Saved brands never move.
 */
export function addNewBrands(brands: SoBrand[], staff: string[], fixed: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  if (!staff.length) return out;
  const qty = new Map(staff.map((s) => [s, 0]));
  for (const b of brands) {
    const p = fixed[brandKey(b.brand)];
    if (p && qty.has(p)) qty.set(p, qty.get(p)! + b.qty);
  }
  const fresh = brands.filter((b) => !fixed[brandKey(b.brand)] || !qty.has(fixed[brandKey(b.brand)])).sort((a, b) => a.qty - b.qty || a.articles - b.articles || a.brand.localeCompare(b.brand));
  for (const b of fresh) {
    const s = staff.reduce((m, x) => (qty.get(x)! < qty.get(m)! ? x : m), staff[0]);
    out[brandKey(b.brand)] = s;
    qty.set(s, qty.get(s)! + b.qty);
  }
  return out;
}

export interface SoPicGroup {
  pic: string;
  brands: SoBrand[];
  articles: number;
  qty: number;
}

/** Brands grouped per PIC (in the configured order), each PIC's brands by pcs. */
export function picGroups(brands: SoBrand[], staff: string[]): SoPicGroup[] {
  return staff.map((pic) => {
    const own = brands.filter((b) => b.pic === pic).sort((a, b) => b.qty - a.qty || a.brand.localeCompare(b.brand));
    return { pic, brands: own, articles: own.reduce((a, b) => a + b.articles, 0), qty: own.reduce((a, b) => a + b.qty, 0) };
  });
}

/** Saved config from its JSON (bad / old data → empty). */
export function parseSoPic(json: unknown): SoPicConfig {
  try {
    const o = typeof json === "string" ? JSON.parse(json) : json;
    const staff = Array.isArray(o?.staff) ? [...new Set((o.staff as unknown[]).map((s) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, 60)).filter(Boolean))].slice(0, 20) : [];
    const brands: Record<string, string> = {};
    if (o?.brands && typeof o.brands === "object")
      for (const [k, v] of Object.entries(o.brands as Record<string, unknown>).slice(0, 300)) {
        const name = String(v ?? "").trim();
        if (staff.includes(name)) brands[brandKey(k).slice(0, 60)] = name;
      }
    return { staff, brands };
  } catch {
    return EMPTY_SO_PIC;
  }
}
