import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/auth/token";
import { normalizeNik } from "@/lib/domain/normalize";
import { OWNER_ONLY_PATHS } from "@/components/shell/nav";

/** Paths a promotor account may open. */
const PROMOTOR_OK = /^\/(soh\/?$|api\/auth\/logout$|api\/access-log$|api\/scan$)/;

/** Optimistic auth gate: every route except /login and the login API needs a valid session. */
export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (pathname === "/login") {
    return session ? NextResponse.redirect(new URL("/home", req.url)) : NextResponse.next();
  }
  if (!session) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Sesi berakhir, silakan login ulang" }, { status: 401 });
    const url = new URL("/login", req.url);
    if (pathname !== "/" && pathname !== "/home") url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }
  // promotor accounts: only the SOH page (+ Scan Harga, logout, view log); anything else goes back to SOH
  if (session.role === "promotor" && !PROMOTOR_OK.test(pathname)) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Akun promotor hanya bisa membuka SOH" }, { status: 403 });
    return NextResponse.redirect(new URL("/soh", req.url));
  }
  // owner-only pages (Stock Ledger, Target Fokus, Administrasi, Reporting, System) and the Markas AI scene file
  // (the /markas page checks this too): every other account goes back to Overview
  if (pathname.startsWith("/markas/") || OWNER_ONLY_PATHS.test(pathname)) {
    const owner = (process.env.ADMIN_NIK ?? "").trim();
    if (!owner || session.role !== "admin" || session.nik !== (normalizeNik(owner) ?? owner)) return NextResponse.redirect(new URL("/home", req.url));
  }
  return NextResponse.next();
}

export const config = {
  // icons & manifest stay public: iPhone / Android fetch them without the session cookie;
  // /api/warm is the keep-warm ping (returns no data)
  matcher: ["/((?!api/auth/login|api/warm$|api/agency/wa$|_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png|icon-192.png|icon-512.png|manifest.webmanifest).*)"],
};
