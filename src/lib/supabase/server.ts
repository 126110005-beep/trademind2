import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { supabaseSettings } from "./config";
import type { Database } from "./database";

/** Acts as the person whose cookies came with the request, so row level security applies. Make one per request. */
export async function createSupabase() {
  const store = await cookies();
  // Links to private pages are prerendered ahead of a click. Checking a session needs the real time, so stop there.
  await io();
  const { url, key, cookieOptions } = supabaseSettings();
  return createServerClient<Database>(url, key, {
    cookieOptions,
    cookies: {
      getAll: () => store.getAll(),
      setAll(list) {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Pages cannot write cookies. src/proxy.ts has already saved a refreshed session by then.
        }
      },
    },
  });
}

/**
 * A server-only client for the paper-order RPC. The publishable key remains the browser's key;
 * the secret key is never returned to a page or used by a client component.
 */
export async function createSupabaseService() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("Set SUPABASE_URL and SUPABASE_SECRET_KEY to record simulated orders.");
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
