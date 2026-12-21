"use client";
import { useState } from "react";
import { Download, FileText, Loader2 } from "lucide-react";
import { loadSheetJS } from "./ImportRawForm";
import { ledgerPdf, type PdfLedgerRow } from "./ledgerPdf";

type XlsxWrite = { utils: { aoa_to_sheet: (r: unknown[][]) => unknown; book_new: () => unknown; book_append_sheet: (b: unknown, s: unknown, n: string) => void }; writeFile: (b: unknown, n: string) => void };

/** Excel (movements) and PDF (Stock Ledger Report layout) of the filtered ledger. */
export function LedgerExcel({ rows, pdf, name, from, to, store, company }: { rows: Array<Array<string | number>>; pdf: PdfLedgerRow[]; name: string; from: string; to: string; store: string; company: string }) {
  const [busy, setBusy] = useState<"" | "x" | "p">("");
  const excel = async () => {
    setBusy("x");
    try {
      const X = (await loadSheetJS()) as unknown as XlsxWrite;
      const wb = X.utils.book_new();
      X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([["Tanggal", "Artikel", "Nama Barang", "Kategori", "Jenis", "Keterangan", "Qty", "Saldo"], ...rows]), "Stock Ledger");
      X.writeFile(wb, `${name}.xlsx`);
    } finally {
      setBusy("");
    }
  };
  const report = async () => {
    setBusy("p");
    try {
      const bytes = await ledgerPdf({ rows: pdf, from, to, store, company });
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${name}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } finally {
      setBusy("");
    }
  };
  return (
    <div className="flex gap-2">
      <button type="button" className="sd-btn primary" onClick={() => void report()} disabled={!!busy || !pdf.length}>
        {busy === "p" ? <Loader2 className="size-4 animate-spin" /> : <FileText className="size-4" />} PDF
      </button>
      <button type="button" className="sd-btn" onClick={() => void excel()} disabled={!!busy || !rows.length}>
        {busy === "x" ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />} Excel
      </button>
    </div>
  );
}
