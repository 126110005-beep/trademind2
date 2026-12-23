import "server-only";
import { createServerClient } from "@supabase/ssr";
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
