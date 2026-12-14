import { test } from "node:test";
import assert from "node:assert/strict";
import { parseStaffNotes, parseTracker, parseTrackerSummary } from "@/lib/parsers/extras";

const GRID = [
  ["Desember", "CX", "", "", "", "", "", "", "NM"],
  ["2026", "Customer Experience", "", "", "", "", "", "", "New Member"],
  [],
  ["", "Date", "Day", "Adi", "Vina", "Total CX", "Total Invoice", "AR", "Date", "Day", "Adi", "Vina", "Total New Member", "Total Invoice", "AR"],
  ["", "12/1/2026", "Selasa", 1, "", 1, 10, "10%", "12/1/2026", "Selasa", "", 1, 1, 10, "10%"],
  ["", "12/2/2026", "Rabu", "", 2, 2, 8, "25%", "12/2/2026", "Rabu", 1, 1, 2, 8, "25%"],
  [],
  ["", "Name", "Total CX", "Total Invoice", "AR", "", "Name", "Total Try On", "Total Invoice", "AR"],
  ["", "Adi", 1, 15, "7%", "", "Adi", 3, 15, "20%"],
  ["", "Vina", 2, 21, "10%", "", "Vina", "", 21, "0%"],
  ["", "Total Store", 3, 36, "8%", "", "Total Store", 3, 36, "8%"],
];

test("New Member block is read like CX/GR", () => {
  const nm = parseTracker(GRID, "2026-12", "NM");
  assert.ok(nm);
  assert.deepEqual(nm.staff, ["Adi", "Vina"]);
  assert.equal(nm.days.reduce((a, d) => a + d.total, 0), 3);
});

test("Try On summary column per staff", () => {
  assert.deepEqual(parseTrackerSummary(GRID, "Total Try On"), { Adi: 3, Vina: 0 });
  assert.equal(parseTrackerSummary(GRID, "Total Something"), null);
});

test("Monitoring Staff notes skip empty rows", () => {
  const notes = parseStaffNotes([
    ["3. CATATAN KESALAHAN STAFF"],
    ["No", "Tanggal", "Nama Staff", "Kategori Kesalahan", "", "Detail Kesalahan", "", "", "", "Tindakan / Coaching", "", "", "", "Status"],
    [1, "05/12/2026", "Adi Muhamad Rizki", "Absensi / Telat", "", "Telat 30 menit", "", "", "", "Teguran lisan", "", "", "", "Selesai"],
    [2, "", "", "", "", "", "", "", "", "", "", "", "", ""],
  ]);
  assert.equal(notes?.length, 1);
  assert.equal(notes?.[0].date, "2026-12-05");
  assert.equal(notes?.[0].status, "Selesai");
});

test("promotor login ID ignores case and extra spaces", async () => {
  const { loginIdKey } = await import("@/lib/domain/normalize");
  assert.equal(loginIdKey("  Promotor   Digiplus Kokas "), loginIdKey("promotor digiplus kokas"));
});
