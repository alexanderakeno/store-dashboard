/**
 * Faktur Pajak request ("Create New Customer Master Request Invoice Tax Form"): the customer's NPWP card is read
 * into the form fields, then a PDF is built = form + payment receipts + NPWP card. Pure.
 */

export interface FpForm {
  /** dd/mm/yyyy printed top right. */
  date: string;
  companyCode: string;
  customerName: string;
  npwpNo: string;
  npwpName: string;
  address: string;
  city: string;
  postalCode: string;
  phone: string;
  /** Sales invoice number on the receipt (file name uses its last 4 digits). */
  invoiceNo: string;
}

/** What the AI reads from the NPWP card (+ receipt). */
export interface FpRead {
  name: string;
  npwp: string;
  address: string;
  city: string;
  postalCode: string;
  invoiceNo: string;
}

const str = (v: unknown, max = 200) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "").replace(/\s+/g, " ").trim().slice(0, max);

/**
 * NPWP as written on the form: 16 digits → "0532.2187.6502.7000"; the old 15-digit number keeps its own
 * format "01.061.173.9-093.000". Anything else is returned as typed.
 */
export function formatNpwp(raw: string): string {
  const d = raw.replace(/\D/g, "");
  if (d.length === 16) return d.replace(/(\d{4})(\d{4})(\d{4})(\d{4})/, "$1.$2.$3.$4");
  if (d.length === 15) return d.replace(/(\d{2})(\d{3})(\d{3})(\d)(\d{3})(\d{3})/, "$1.$2.$3.$4-$5.$6");
  return raw.trim();
}

/** AI reply (any shape) → clean fields. */
export function normalizeRead(x: unknown): FpRead {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const postal = str(o.postalCode, 10).replace(/\D/g, "");
  return {
    name: str(o.name, 120),
    npwp: formatNpwp(str(o.npwp, 40)),
    address: str(o.address, 240).toUpperCase(),
    city: str(o.city, 80).toUpperCase(),
    postalCode: postal.length === 5 ? postal : "",
    invoiceNo: str(o.invoiceNo, 30).replace(/[^0-9A-Za-z-]/g, ""),
  };
}

/** "2026-12-14" → "14/12/2026". */
export const fpDate = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split("-").reverse().join("/") : iso);

/**
 * "FP_QF10_2425.pdf": last 4 digits of the sales invoice number (100012425 → 2425); without one, the form date (ddmm).
 */
export function fpFileName(storeCode: string, invoiceNo: string, date: string): string {
  const inv = invoiceNo.replace(/\D/g, "");
  const tail = inv.length >= 4 ? inv.slice(-4) : date.replace(/\D/g, "").slice(0, 4) || "0000";
  return `FP_${(storeCode || "STORE").replace(/[^A-Za-z0-9]+/g, "")}_${tail}.pdf`;
}

/** Fields that must be filled before the PDF can be made. */
export function fpMissing(f: FpForm): string[] {
  const out: string[] = [];
  if (!f.customerName.trim()) out.push("Customer Name");
  if (f.npwpNo.replace(/\D/g, "").length < 15) out.push("NPWP No.");
  if (!f.address.trim()) out.push("Address");
  if (!f.city.trim()) out.push("City");
  return out;
}
