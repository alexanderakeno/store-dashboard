import "server-only";
import { normalizeRead, type FpRead } from "@/lib/domain/fakturPajak";
import { askAiFiles } from "@/lib/pettyCash";

const prompt = (npwp: number, receipts: number) => `Foto 1${npwp > 1 ? `–${npwp}` : ""} = kartu NPWP (Indonesia)${receipts ? `; foto berikutnya (${receipts}) = struk penjualan / slip EDC toko` : ""}.
Isi form permintaan faktur pajak. Balas HANYA JSON:
{"name": "...", "npwp": "...", "address": "...", "city": "...", "postalCode": "...", "invoiceNo": "..."}

Aturan:
- name = nama wajib pajak di kartu. Badan usaha ditulis "PT. Nama Perusahaan" dengan huruf kapital di awal kata (mis. "EMPAT PILAR ADIDAYA" → "PT. Empat Pilar Adidaya", "BANK MANDIRI (PERSERO) TBK" → "PT. Bank Mandiri (Persero) Tbk"). Kalau di kartu tertulis CV / Yayasan / Koperasi, pakai itu, bukan PT. Orang pribadi: nama saja.
- npwp = nomor NPWP. Kalau ada NPWP16 / 16 digit, pakai yang 16 digit; kalau hanya 15 digit, pakai itu. Hanya angka dan tanda baca seperti di kartu.
- address = alamat di kartu TANPA kelurahan, kecamatan, kota dan provinsi (itu masuk city), huruf kapital. Contoh: "MENARA JAKARTA TOWER FORTUNE LANTAI 33 UNIT MNO, JL. KOMP KOTA BARU RT.000/000".
- city = kota dan provinsi, huruf kapital, tanpa "KOTA ADM." / "KOTA ADMINISTRASI". Contoh: "JAKARTA PUSAT, DKI JAKARTA", "JAKARTA SELATAN, DKI JAKARTA".
- postalCode = kode pos 5 digit. Pakai yang tertulis di kartu; kalau tidak tertulis, kode pos kelurahan di alamat itu HANYA jika kamu yakin; selain itu "".
- invoiceNo = nomor INVOICE NO. di struk penjualan (bukan nomor EDC / trace / approval), "" kalau tidak ada struk.`;

/** NPWP card page(s) first, then receipt pages (JPEG base64) → form fields. Nothing is stored. */
export async function readNpwp(npwp: string[], receipts: string[]): Promise<FpRead> {
  const files = [...npwp, ...receipts].map((data) => ({ mime: "image/jpeg", data }));
  // no reply budget: keeps the short per-model timeout (~20 s), so a busy model is skipped quickly for the next one
  const text = await askAiFiles(files, prompt(npwp.length, receipts.length));
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("AI tidak mengembalikan data");
  return normalizeRead(JSON.parse(m[0]));
}
