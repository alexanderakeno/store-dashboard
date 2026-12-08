/**
 * Items that are not physical stock on the accessories shelf: Qoala / Koala device protection and
 * provider products (Telkomsel, Indosat, XL, …: eSIM / postpaid plans, starter packs). Hidden from the
 * SOH page and left out of the stock opname form.
 */

/** Brands (accessories price list) that are protection / provider products. */
const BRANDS = /^(qoala|koala|telkomsel|indosat|indosat ooredoo|im3|xl|xl axiata|axis|smartfren|tri|by\.u)$/i;
/** SAP article prefixes: KLA = Qoala/Koala protection, TSL = Telkomsel. */
const PREFIX = /^(KLA|QOA|TSL|ISAT|IOH|XLA|SMF)/;
/** Description words (bare "XL" is a size — only with a provider word next to it). */
const WORDS = /\b(QOALA|KOALA|TELKOMSEL|INDOSAT|OOREDOO|IM3|SMARTFREN|AXIS|BY\.U|KARTU PERDANA|SIMPATI|XL\s+(AXIATA|PRIORITAS|PRABAYAR|PASCABAYAR|HOME|SATU|PERDANA))\b|^PROTEKSI\b|\bHCI TIER\b|\bESIM HALO|\bHALO\+|^HALO IPHONE/i;

export const isNonStockBrand = (brand: string) => BRANDS.test(brand.trim().replace(/\s+/g, " "));

export function isNonStock(x: { article: string; description?: string; brand?: string }): boolean {
  if (x.brand && isNonStockBrand(x.brand)) return true;
  if (PREFIX.test(x.article.trim().toUpperCase())) return true;
  return WORDS.test((x.description ?? "").trim());
}
