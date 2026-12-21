"use client";
import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { loadSheetJS } from "./ImportRawForm";

type XlsxWrite = { utils: { aoa_to_sheet: (r: unknown[][]) => unknown; book_new: () => unknown; book_append_sheet: (b: unknown, s: unknown, n: string) => void }; writeFile: (b: unknown, n: string) => void };

/** Rows: [tanggal, artikel, nama, kategori, jenis, keterangan, qty, saldo]. */
export function LedgerExcel({ rows, name }: { rows: Array<Array<string | number>>; name: string }) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const X = (await loadSheetJS()) as unknown as XlsxWrite;
      const wb = X.utils.book_new();
      X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([["Tanggal", "Artikel", "Nama Barang", "Kategori", "Jenis", "Keterangan", "Qty", "Saldo"], ...rows]), "Stock Ledger");
      X.writeFile(wb, `${name}.xlsx`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" className="sd-btn" onClick={() => void run()} disabled={busy || !rows.length}>
      {busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />} Excel
    </button>
  );
}
