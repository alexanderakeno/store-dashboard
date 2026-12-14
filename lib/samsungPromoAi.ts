import "server-only";
import { askAiFiles } from "@/lib/pettyCash";

/** Instructions for reading the pictures of one section of the "List Promo Samsung" deck. */
export const samsungSectionPrompt = (title: string, cover: string, context: string) => `Kamu membaca gambar-gambar (screenshot tabel Excel) dari SATU bagian presentasi "List Promo Samsung" untuk toko retail di Indonesia.
Judul bagian: "${title}". Sampul presentasi: "${cover.replace(/\n/g, " ")}".
${context ? `Bagian ini sudah dibaca sebagian sebelumnya (gambar lain); ini hasilnya, pakai nama sheet yang sama bila tabel lanjutan:\n${context}\n` : ""}
Gambar berurutan sesuai slide. Isinya bisa berupa:
1. Tabel ringkasan: No | Nama Product | Tipe Promo | Promo Benefit | Promo Code | Periode | Details.
2. Header detail, mis. "TRADE IN - GALAXY S26 FE" + "PROMO PERIOD: 1 - 31 DESEMBER 2026".
3. Tabel detail "Tipe product yang berlaku": Article Code | Product Variant | <X> Benefit | Promo Code (kadang ada kolom tambahan "Additional ... Booster" | Promo Code).
4. Promo Rules / Syarat Trade In / ketentuan lain (teks).
5. "List item yang dapat dipilih sebagai pasangan PWP": Kategori | Kode Artikel | Product Description (bisa 2 kolom berdampingan).

Balas HANYA JSON (tanpa markdown):
{"rows":[{"no":1,"product":"GALAXY S26 FE 8/256GB","type":"Trade In","value":1250000,"code":"TR26FE1250","period":"1 - 31 Desember 2026","ranges":[{"from":"2026-12-01","to":"2026-12-31"}],"details":"Semua promo dapat digabungkan dalam 1x transaksi"}],
 "sheets":[{"name":"TRADE IN - GALAXY S26 FE","period":"1 - 31 DESEMBER 2026","ranges":[{"from":"2026-12-01","to":"2026-12-31"}],"notes":["A. Promo ini dapat digabungkan dengan ..."],"articles":[["SSUSM-S741BZVCXID","GALAXY S26 FE 8/256GB BLUEBERRY",1250000,"TR26FE1250"]]}],
 "pairs":[{"sheet":"PWP - GALAXY S26 FE","items":[["SSUSM-X840NZADXID","GALAXY TAB S12 PLUS WIFI 12GB/256GB GRAY"]]}]}

Aturan:
- rows: SATU objek per baris Tipe Promo di tabel ringkasan. Sel "No", "Nama Product", "Periode", "Details" yang digabung (merged) berlaku untuk semua baris di sampingnya: ulangi nilainya. Satu sel Nama Product berisi 2 produk (mis. "GALAXY Z FLIP 7" dan "GALAXY Z FOLD 7" dipisah garis) → buat row terpisah per produk. value = angka Rupiah bulat ("1.250.000" → 1250000), kosong → 0. code persis seperti tertulis ("BR via ETP" tetap ditulis "BR via ETP"). Periode kosong → "".
- sheets: SATU objek per tabel detail. name = teks header detail (mis. "TRADE IN - GALAXY S26 FE", "PWP - GALAXY TAB S12"); tanpa header → "<TIPE PROMO> - <produk>". Jika tabel punya kolom tambahan Booster, buat sheet KEDUA bernama "ADDITIONAL TRADE IN BOOSTER - <produk>" atau "ADDITIONAL PWP BOOSTER - <produk>" (sesuai jenisnya) berisi artikel yang sama dengan nilai & kode booster; periode booster ambil dari baris ringkasan dengan kode booster itu.
- articles: SEMUA baris, satu per kode artikel. Sel benefit / kode yang digabung (merged) berlaku untuk semua artikel di sampingnya. Baca kode artikel huruf demi huruf dengan teliti (mis. "SSUSM-F976BZKDXID"); huruf O vs angka 0: kode Samsung memakai huruf di posisi warna/region (mis. "...BZKDXID"). Benefit kosong → 0.
- notes: teks Promo Rules, Syarat Trade In ("Ketentuan: Penjelasan" satu poin per baris), dan ketentuan lain untuk sheet di bagian ini. Taruh di sheet yang paling relevan (rules PWP → sheet PWP, syarat trade in → sheet TRADE IN). Pendek per poin, jangan dipotong maknanya.
- pairs: setiap tabel pasangan PWP. sheet = nama sheet PWP (bukan booster) yang memakai daftar ini. items: [kode artikel, deskripsi] untuk SETIAP baris (kedua kolom jika berdampingan). Lengkap, jangan diringkas.
- Tanggal: "1 - 31 Desember 2026" → 2026-12-01 s/d 2026-12-31; "16 September - 31 Desember 2026" → 2026-09-16 s/d 2026-12-31; "11 - 14 Desember 2026" → 2026-12-11 s/d 2026-12-14.
- Jangan mengarang. Gambar tanpa tabel/teks promo (logo, foto produk) diabaikan. Tidak ada isi untuk sebuah kunci → [].`;

/** Read up to a few pictures (JPEG base64) of one deck section; returns the parsed JSON answer. */
export async function readSamsungSection(images: string[], title: string, cover: string, context: string): Promise<unknown> {
  const reply = await askAiFiles(images.map((data) => ({ mime: "image/jpeg", data })), samsungSectionPrompt(title, cover, context), { maxTokens: images.length > 1 ? 24_000 : 12_000 });
  const m = reply.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("AI tidak mengembalikan data promo");
  try {
    return JSON.parse(m[0]);
  } catch {
    throw new Error("Balasan AI terpotong / tidak valid");
  }
}
