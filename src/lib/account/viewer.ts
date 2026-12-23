import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { accountsEnabled } from "../supabase/config";
import { createSupabase } from "../supabase/server";
import { signInPath } from "./paths";

export interface Viewer {
  id: string;
  email: string;
}

/** Who is asking, from a session whose signature has been checked. Null when signed out. */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  if (!accountsEnabled) return null;
  const supabase = await createSupabase();
  const { data } = await supabase.auth.getClaims();
  return data ? { id: data.claims.sub, email: data.claims.email ?? "" } : null;
});

/** For pages and actions that need an account. `next` is where signing in leads back to. */
export async function requireViewer(next: string): Promise<Viewer> {
  return (await getViewer()) ?? redirect(signInPath(next));
}
