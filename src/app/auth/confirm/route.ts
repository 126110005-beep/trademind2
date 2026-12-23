import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { EmailOtpType } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";
import { safeNext } from "@/lib/account/paths";
import { RECOVERY_COOKIE, RECOVERY_SECONDS } from "@/lib/account/recovery";
import { accountsEnabled } from "@/lib/supabase/config";
import { createSupabase } from "@/lib/supabase/server";

const TYPES: EmailOtpType[] = ["signup", "email", "recovery", "email_change", "magiclink", "invite"];

/** Links in emails end here. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const next = safeNext(params.get("next"));
  const resetting = next === "/reset-password/new";
  // The "#" stops the browser from carrying a token in the old address over to the next page.
  const giveUp = (notice: string) => redirect(`${resetting ? "/reset-password" : "/sign-in"}?notice=${notice}#form`);

  if (!accountsEnabled) redirect("/");
  if (params.has("error") || params.has("error_code")) giveUp("expired");

  const supabase = await createSupabase();
  const code = params.get("code");
  const hash = params.get("token_hash");
  const type = TYPES.find((known) => known === params.get("type"));
  let recovering = false;

  if (code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    // Without the cookie from the browser that asked, the address is still confirmed, but nobody is signed in.
    if (error) giveUp(resetting ? "other-browser" : "confirmed");
    recovering = data && "redirectType" in data && data.redirectType === "recovery";
  } else if (hash && type) {
    const { error } = await supabase.auth.verifyOtp({ token_hash: hash, type });
    if (error) giveUp("expired");
    recovering = type === "recovery";
  } else {
    giveUp(resetting ? "expired" : "confirmed");
  }

  if (recovering) {
    (await cookies()).set(RECOVERY_COOKIE, "1", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: RECOVERY_SECONDS,
      path: "/",
    });
    redirect("/reset-password/new");
  }
  redirect(next);
}
