import "server-only";
import { askAiFiles, type AiFile } from "@/lib/pettyCash";

/** Instructions for reading one program letter (bank card promo + BNPL / paylater) into JSON. */
export const bankPromoPrompt = (store: string, today: string) => `Kamu membaca SATU program letter promo pembayaran untuk toko retail gadget di Indonesia (grup MAP: Digimap, Digiplus, dll.).
Toko yang membaca: ${store || "Digiplus"}. Hari ini ${today}.
Balas HANYA JSON (tanpa teks lain, tanpa markdown) dengan bentuk:
{"title":"judul promo singkat","category":"bank"|"apple"|"android"|"po","brand":"Oppo","ranges":[{"from":"YYYY-MM-DD","to":"YYYY-MM-DD"}],"terms":["S&K umum, satu poin per item"],"items":[ITEM,...],"po":PO}
PO (HANYA untuk category "po", selain itu null) = {"dates":[{"label":"PO","from":"YYYY-MM-DD","to":"YYYY-MM-DD"},{"label":"Pick up","from":"…","to":"…"},{"label":"MAP Poin","from":"…","to":"…"}],"rows":[{"model":"Oppo Reno 17F 5G","variant":"8/128GB","colors":"Blue · Brown","price":9499000,"map":150000}]}
ITEM = {"kind":"bank"|"bnpl","provider":"BCA","name":"Direct Discount","scheme":"cara pemberian","tenor":"3, 6, 12, 18 & 24 bln","tiers":[{"min":3000000,"max":4999999,"value":200000}],"minTrx":null,"products":"Semua produk","codes":["BCANATARU26"],"ranges":[{"from":"YYYY-MM-DD","to":"YYYY-MM-DD"}],"notes":["syarat khusus baris ini"]}

Aturan:
- category: "bank" jika promo kartu/BNPL berlaku untuk banyak/semua produk; "android" jika surat khusus 1 brand/produk Android (Oppo, Samsung, Xiaomi, vivo, …); "apple" jika khusus produk Apple; "po" jika program pre-order (PO) produk baru (judul/isi menyebut PO / pre-order), brand tetap diisi. brand = nama brand untuk android/apple, "" untuk bank.
- Program PO: rows = satu baris per model + RAM/storage (gabungkan warna ke "colors"), price = RRP, map = MAP Poin (null jika tidak ada). ITEM untuk PO = setiap benefit pembelian (MAP Poin, gratis aksesoris, voucher, garansi, dll.): kind "bank", provider "Benefit PO", name = nama benefit, scheme = "Senilai RpX · INPUT ETP" atau "Senilai RpX · tidak input ETP" (+ cara klaim singkat), codes = artikel/kode yang diinput di ETP, tiers [].
- title: nama program sesuai surat/nama file, tanpa kata "Program Letter" (mis. "Merry Deals Happy New Year", "NPI Oppo Find X10").
- kind "bank" = promo kartu kredit/debit bank (BCA, Mandiri, BRI, BNI, CIMB, BSI, Permata, UOB, BTN, …). kind "bnpl" = paylater / pembiayaan (HCI/Home Credit, Indodana, Kredivo, SPayLater, Akulaku, Danakini, Kredit Plus, …).
- Satu ITEM per bank/provider per skema. Jika satu tabel tier berlaku untuk beberapa bank sekaligus (mis. BNI, CIMB, BSI, Permata, UOB dengan tier yang sama), buat ITEM terpisah untuk SETIAP bank dengan tier yang sama, tenor & kode remarks masing-masing.
- tiers: setiap baris "Min. Transaksi → Disc/Cashback". "3,000,000 – 4,999,999" → min 3000000, max 4999999. ">=25,000,000" → min 25000000, max null. ">20,000,000" → min 20000001. Angka bulat Rupiah. Promo tanpa potongan uang (cicilan 0%, free waive, true zero) → tiers [] dan isi minTrx.
- scheme: singkat & jelas untuk kasir, mis. "Direct Discount, potong di depan · MOP: Cashback Bank", "Cashback by billing, maks. 5 bln setelah promo", "Bunga 0%, tanpa DP, tanpa admin", "Bunga 0%, tanpa DP, admin 6% (6 bln) / 9% (12 bln)".
- codes: SEMUA kode yang harus diinput kasir (Remarks, voucher code, kode MOP). Tidak ada → [].
- ranges: periode item ini. "7 Desember 2026 – 11 Januari 2027" → from 2026-12-07 to 2027-01-11. "1 Jan - 31 Dec 26" → 2026-01-01 s/d 2026-12-31. Bank tertentu punya periode berbeda (mis. "BCA: 7 Des'26 - 3 Jan'27") → pakai periode itu untuk item bank tsb. Tanpa periode khusus → periode umum surat.
- Jika satu bank memberi DUA potongan (subsidi internal/chip-in toko + potongan/cashback bank), buat satu ITEM berisi keduanya: tiers = total potongan, scheme menjelaskan pembagiannya, codes berisi semua remarks.
- products: produk yang berlaku ("Semua produk", "Apple only", "Apple & Android", "Android only", "iPhone 18 Pro & Pro Max", …).
- notes: syarat khusus baris itu yang penting untuk kasir (mis. "Wajib digesek di EDC PVS", "Shark Ninja hanya s/d 12 bln", "Khusus user Priority & Advance", "Admin start 299rb (<10jt) / 399rb (>10jt)"). Maks 4 poin, pendek.
- LEWATI item yang jelas TIDAK berlaku untuk toko ${store || "Digiplus"}: mis. kode/brand yang tertulis "Digimap" saja (bukan Digiplus), atau promo yang hanya untuk daftar toko tertentu yang tidak memuat toko ini. Item "All products - Digiplus" / tanpa batasan toko → ikut.
- LEWATI item yang periodenya sudah berakhir sebelum ${today}.
- terms: S&K umum surat (termasuk S&K khusus seperti "BCA Free Waive"), ringkas, satu kalimat per poin, maks 25 poin. Jangan tulis link atau nama orang kontak.
- Jangan mengarang. Jika ragu, ambil persis dari dokumen.`;

/** Read a program letter file (PDF / image) or its text (Excel converted in the browser) with the AI. */
export async function readBankLetter(input: { file?: AiFile; text?: string }, store: string, today: string): Promise<unknown> {
  const prompt = bankPromoPrompt(store, today) + (input.text ? `\n\nISI DOKUMEN (dari Excel, per sheet, kolom dipisah " | "):\n${input.text}` : "");
  const reply = await askAiFiles(input.file ? [input.file] : [], prompt, { maxTokens: 16_000 });
  const m = reply.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("AI tidak mengembalikan data promo");
  try {
    return JSON.parse(m[0]);
  } catch {
    throw new Error("Balasan AI terpotong / tidak valid. Coba lagi, atau pecah file menjadi beberapa bagian.");
  }
}
