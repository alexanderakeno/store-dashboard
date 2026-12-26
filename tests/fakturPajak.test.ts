import { test } from "node:test";
import assert from "node:assert/strict";
import { formatNpwp, fpDate, fpFileName, fpMissing, normalizeRead } from "@/lib/domain/fakturPajak";

test("NPWP 16 and 15 digits are written like the form", () => {
  assert.equal(formatNpwp("0532 2187 6502 7000"), "0532.2187.6502.7000");
  assert.equal(formatNpwp("0010 6117 3909 3000"), "0010.6117.3909.3000");
  assert.equal(formatNpwp("01.061.173.9-093.000"), "01.061.173.9-093.000");
  assert.equal(formatNpwp("010611739093000"), "01.061.173.9-093.000");
});

test("AI reply is cleaned", () => {
  const r = normalizeRead({ name: " PT. Empat Pilar Adidaya ", npwp: "0532218765027000", address: "Menara Jakarta", city: "Jakarta Pusat, DKI Jakarta", postalCode: "10610", invoiceNo: "100012425" });
  assert.equal(r.npwp, "0532.2187.6502.7000");
  assert.equal(r.address, "MENARA JAKARTA");
  assert.equal(r.city, "JAKARTA PUSAT, DKI JAKARTA");
  assert.equal(r.postalCode, "10610");
  assert.equal(normalizeRead({ postalCode: "123" }).postalCode, "");
  assert.equal(normalizeRead(null).name, "");
});

test("file name uses the invoice tail, else the date", () => {
  assert.equal(fpFileName("QF10", "100012425", "14/12/2026"), "FP_QF10_2425.pdf");
  assert.equal(fpFileName("QF10", "", "14/12/2026"), "FP_QF10_1412.pdf");
  assert.equal(fpDate("2026-12-14"), "14/12/2026");
});

test("required fields", () => {
  const f = { date: "", companyCode: "QF10", customerName: "", npwpNo: "123", npwpName: "", address: "", city: "", postalCode: "", phone: "", invoiceNo: "" };
  assert.deepEqual(fpMissing(f), ["Customer Name", "NPWP No.", "Address", "City"]);
});
