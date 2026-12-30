import { NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";

const PUBLIC = ["/login", "/privacy", "/auth", "/no-access", "/api/leads", "/api/worker", "/api/cron", "/tracker", "/sw.js", "/manifest.webmanifest"];

// Refreshes the Supabase session cookie on every request and sends signed-out visitors to /login.
// Who may see what is decided on the server (src/lib/auth.js), not here.
// The CRM has one address. The older Vercel one still ran on the old Tokyo database after the move to Mumbai
// (24 Dec 2026), so work done there went missing for everyone else: send it all, scheduled jobs too, to the real one.
const HOME = "https://inloophub.com";
const OLD_HOSTS = ["inloop-crm.vercel.app"];

export async function proxy(request) {
  const host = request.headers.get("host") || "";
  // Google sign-in only comes back to the address without www
  const www = host === "www.inloophub.com" && !request.nextUrl.pathname.startsWith("/api/");
  if (www || OLD_HOSTS.includes(host)) return NextResponse.redirect(new URL(request.nextUrl.pathname + request.nextUrl.search, HOME), 308);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.next({ request });

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(list) {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  // Verifies the signed login token locally (and refreshes it when it's about to expire)
  const { data } = await supabase.auth.getClaims().catch(() => ({ data: null }));
  let user = data?.claims || null;
  // Safety net: only ask the auth server when the local check couldn't confirm a login
  if (!user && request.cookies.getAll().some((c) => c.name.startsWith("sb-"))) user = (await supabase.auth.getUser()).data?.user || null;

  const path = request.nextUrl.pathname;
  if (!user && !PUBLIC.some((p) => path === p || path.startsWith(p + "/"))) {
    const login = request.nextUrl.clone();
    login.pathname = "/login";
    login.search = "";
    return NextResponse.redirect(login);
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
