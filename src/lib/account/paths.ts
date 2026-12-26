/** Pages that make no sense without an account. */
const PRIVATE = ["/account", "/watchlists", "/paper", "/alerts"];
/** Pages that make no sense with one. */
const GUEST = ["/sign-in", "/sign-up"];

const within = (pathname: string, roots: string[]) =>
  roots.some((root) => pathname === root || pathname.startsWith(`${root}/`));

export const isPrivate = (pathname: string) => within(pathname, PRIVATE);
export const isGuestOnly = (pathname: string) => within(pathname, GUEST);

/** Where to go after signing in. Only ever a page on this site, whatever the address bar said. */
export function safeNext(value: unknown, fallback = "/dashboard"): string {
  if (typeof value !== "string" || !value.startsWith("/")) return fallback;
  try {
    const { origin, pathname, search, hash } = new URL(value, "http://site.invalid");
    // "//evil.example" and "/\evil.example" also start with a slash, but lead elsewhere. "/.//evil.example" stays
    // here at first, then turns into "//evil.example" once the dot is resolved.
    if (origin !== "http://site.invalid" || pathname.startsWith("//") || isGuestOnly(pathname)) return fallback;
    return `${pathname}${search}${hash}`;
  } catch {
    return fallback;
  }
}

export const signInPath = (next: string) => `/sign-in?next=${encodeURIComponent(next)}`;
