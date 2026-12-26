import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isGuestOnly, isPrivate, safeNext, signInPath } from "@/lib/account/paths";
import { accountsEnabled, supabaseSettings } from "@/lib/supabase/config";

/**
 * Keeps sessions fresh, because pages can read cookies but not write them, and turns signed-out visitors
 * away from private pages before anything is sent. Pages and actions still check the session themselves.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  if (!accountsEnabled) return response;

  const { url, key, cookieOptions } = supabaseSettings();
  const supabase = createServerClient(url, key, {
    cookieOptions,
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(list, headers) {
        // The page being rendered must see the new session too, not only the browser.
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
        for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
      },
    },
  });
  // Nothing may run between creating the client and this call, or people get signed out at random.
  const { data } = await supabase.auth.getClaims();

  const { pathname, search, searchParams } = request.nextUrl;
  if (!data && isPrivate(pathname)) return redirect(request, response, signInPath(pathname + search));
  if (data && isGuestOnly(pathname) && request.method === "GET")
    return redirect(request, response, safeNext(searchParams.get("next")));
  return response;
}

/** Carries over the cookies of a session that was refreshed or ended along the way. */
function redirect(request: NextRequest, from: NextResponse, path: string) {
  const response = NextResponse.redirect(new URL(path, request.url));
  for (const cookie of from.cookies.getAll()) response.cookies.set(cookie);
  for (const name of ["cache-control", "expires", "pragma"]) {
    const value = from.headers.get(name);
    if (value) response.headers.set(name, value);
  }
  return response;
}

export const config = {
  // Visitors without a session skip this on public pages, which then come straight from the CDN.
  // Long sessions are split over cookies that end in .0, .1 and so on.
  matcher: [
    "/account/:path*",
    "/watchlists/:path*",
    "/paper/:path*",
    "/alerts/:path*",
    {
      source: "/((?!_next/|api/|.*\\.(?:ico|png|svg|jpg|webp|txt|xml|woff2)$).*)",
      has: [{ type: "cookie", key: "trademind-auth" }],
    },
    {
      source: "/((?!_next/|api/|.*\\.(?:ico|png|svg|jpg|webp|txt|xml|woff2)$).*)",
      has: [{ type: "cookie", key: "trademind-auth.0" }],
    },
  ],
};
