import { NextResponse } from "next/server";
import { recordAccess } from "@/lib/accessLog";
import { authenticate } from "@/lib/auth/session";
import { DEVICE_COOKIE, DEVICE_COOKIE_MAX_AGE, deviceIdFrom, newDeviceId } from "@/lib/domain/access";
import { normalizeNik } from "@/lib/domain/normalize";
import { clearFailures, loginBlocked, recordFailure } from "@/lib/auth/rateLimit";
import { SESSION_COOKIE, cookieOptions, signSession } from "@/lib/auth/token";
import { assertSameOrigin, handle, jsonBody } from "@/lib/http";
import { BLOCKED_MESSAGE, isBlockedDevice } from "@/config/blockedDevices";

export async function POST(req: Request) {
  return handle(async () => {
    assertSameOrigin(req);
    const body = await jsonBody<{ nik?: string; password?: string }>(req);
    const nik = String(body.nik ?? "").trim().slice(0, 40);
    const password = String(body.password ?? "").slice(0, 200);
    const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
    // every browser gets its own random code, so the access log can tell two devices of the same type apart
    const known = deviceIdFrom(req.headers.get("cookie"));
    const deviceId = known || newDeviceId();
    const withDevice = (res: NextResponse) => {
      if (!known) res.cookies.set(DEVICE_COOKIE, deviceId, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: DEVICE_COOKIE_MAX_AGE });
      return res;
    };

    if (isBlockedDevice(known)) return NextResponse.json({ error: BLOCKED_MESSAGE }, { status: 403 });

    const block = loginBlocked(ip, nik);
    if (block.blocked)
      return NextResponse.json(
        { error: `Terlalu banyak percobaan. Coba lagi dalam ${Math.ceil(block.retryAfterSec / 60)} menit.` },
        { status: 429, headers: { "Retry-After": String(block.retryAfterSec) } },
      );

    const session = await authenticate(nik, password);
    if (!session) {
      recordFailure(ip, nik);
      // only a plausible NIK (digits) is stored, so a failed login can't write arbitrary text to the sheet
      const failedNik = normalizeNik(nik);
      if (failedNik) recordAccess(req, "login_failed", { nik: failedNik.slice(0, 20) }, "", deviceId);
      return withDevice(NextResponse.json({ error: "NIK / ID atau password salah" }, { status: 401 }));
    }
    clearFailures(ip, nik);
    recordAccess(req, "login", session, "", deviceId);
    const res = NextResponse.json({ ok: true, role: session.role, name: session.name });
    res.cookies.set(SESSION_COOKIE, await signSession(session), cookieOptions);
    return withDevice(res);
  });
}
