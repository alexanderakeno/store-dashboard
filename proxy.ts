import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/auth/token";
import { normalizeNik } from "@/lib/domain/normalize";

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
  // the Markas AI scene file is owner only (the /markas page checks this too)
  if (pathname.startsWith("/markas/")) {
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
