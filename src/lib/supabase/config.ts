/**
 * Accounts are optional: without these two settings the market pages work and nothing asks to sign in.
 * Both values are read on the server only. The publishable key is safe to show, but no page needs it.
 */
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_PUBLISHABLE_KEY;

export const accountsEnabled = Boolean(url && key);

/** src/proxy.ts repeats this name, because Next.js reads its matcher without running any code. */
export const AUTH_COOKIE = "trademind-auth";

export const supabaseSettings = () => {
  if (!url || !key) throw new Error("Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY to use accounts.");
  return {
    url,
    key,
    // Scripts in the page never need the session, so they cannot read it either.
    cookieOptions: { name: AUTH_COOKIE, httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const },
  };
};
