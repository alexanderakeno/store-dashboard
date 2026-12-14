"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * Access log: name shown for one device code (interface only — the log itself is not changed).
 * Saving replaces the whole alias list (APP_Records kind "device-alias").
 */
export function DeviceName({ code, fallback, aliases, date }: { code: string; fallback: string; aliases: Record<string, string>; date: string }) {
  const router = useRouter();
  const [edit, setEdit] = useState(false);
  const [value, setValue] = useState(aliases[code] ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async (name: string) => {
    setBusy(true);
    setErr("");
    const next = { ...aliases };
    if (name.trim()) next[code] = name.trim().slice(0, 40);
    else delete next[code];
    try {
      const r = await fetch("/api/records", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "device-alias", date, rows: Object.entries(next).map(([key, n]) => ({ key, data: { name: n } })) }),
      });
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `Gagal (${r.status})`);
      setEdit(false);
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (!edit)
    return (
      <span className="inline-flex items-center gap-1">
        <b>{aliases[code] || fallback}</b>
        <button type="button" onClick={() => setEdit(true)} className="text-[11px] font-semibold text-blue-600 hover:underline">ubah nama</button>
      </span>
    );
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <input className="sd-input !h-7 !w-40 !py-0 text-sm" value={value} maxLength={40} placeholder={fallback} onChange={(e) => setValue(e.target.value)} autoFocus />
      <button type="button" className="sd-btn !h-7 !px-2 !py-0 text-xs" disabled={busy} onClick={() => save(value)}>Simpan</button>
      <button type="button" className="text-xs text-slate-500" disabled={busy} onClick={() => (aliases[code] ? save("") : setEdit(false))}>{aliases[code] ? "Hapus nama" : "Batal"}</button>
      {err && <span className="text-xs text-rose-600">{err}</span>}
    </span>
  );
}
