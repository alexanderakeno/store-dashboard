import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { appConfig } from "@/config/app";
import { requireAdmin } from "@/lib/auth/session";
import { loginIdKey, normalizeNik } from "@/lib/domain/normalize";
import { BadRequest, assertSameOrigin, handle, jsonBody } from "@/lib/http";
import { dataSource } from "@/lib/repositories";

/**
 * Admin: create/update a read-only account. Only bcrypt hashes are stored.
 * role "viewer" = staff, logs in with a NIK; role "promotor" = logs in with a text ID and only sees SOH.
 */
export async function POST(req: Request) {
  return handle(async () => {
    assertSameOrigin(req);
    const s = await requireAdmin();
    const b = await jsonBody<{ nik?: string; name?: string; password?: string; active?: boolean; role?: string }>(req);
    const role = b.role === "promotor" ? "promotor" : "viewer";
    const ds = dataSource();
    const users = await ds.listUsers();
    let nik: string | null;
    if (role === "promotor") {
      const id = String(b.nik ?? "").trim().replace(/\s+/g, " ");
      if (!/^[\p{L}\p{N} ._-]{3,40}$/u.test(id)) throw new BadRequest("ID promotor 3–40 karakter (huruf, angka, spasi)");
      // the same ID (any case) is the same account
      nik = users.find((u) => u.role === "promotor" && loginIdKey(u.nik) === loginIdKey(id))?.nik ?? id;
      if (users.some((u) => u.role !== "promotor" && u.nik === nik)) throw new BadRequest("ID sudah dipakai akun staff");
    } else {
      nik = normalizeNik(b.nik);
      if (!nik) throw new BadRequest("NIK tidak valid");
    }
    const name = String(b.name ?? "").trim().slice(0, 80);
    if (nik === normalizeNik(appConfig().adminNik)) throw new BadRequest("NIK admin diatur lewat env, bukan di sini");
    const existing = users.find((u) => u.nik === nik);
    if (existing && existing.role !== role) throw new BadRequest(role === "promotor" ? "ID sudah dipakai akun staff" : "NIK sudah dipakai akun promotor");
    const password = String(b.password ?? "");
    if (!existing && password.length < 8) throw new BadRequest("Password minimal 8 karakter");
    if (password && password.length < 8) throw new BadRequest("Password minimal 8 karakter");
    if (!name && !existing && role === "viewer") throw new BadRequest("Nama wajib diisi");
    await ds.saveUser({
      nik,
      name: name || existing?.name || nik,
      role,
      passwordHash: password ? await bcrypt.hash(password, 12) : existing!.passwordHash,
      active: b.active ?? true,
    });
    await ds.audit({ nik: s.nik, action: existing ? "user.update" : "user.create", detail: nik }).catch(() => {});
    return NextResponse.json({ ok: true });
  });
}
