"use server";

import { createClient } from "@supabase/supabase-js";
import { refresh } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { supabaseSettings } from "../supabase/config";
import { createSupabase } from "../supabase/server";
import type { FormState } from "./form";
import { safeNext } from "./paths";
import { RECOVERY_COOKIE } from "./recovery";
import { displayNameRule, emailRule, explainAuthError, passwordRule, WRONG } from "./rules";
import { requireViewer } from "./viewer";

const text = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
};

/** Where links in emails lead. Next.js has already checked that this header matches the host. */
async function confirmUrl(next: string): Promise<string> {
  const origin = (await headers()).get("origin") ?? "";
  return `${origin}/auth/confirm?next=${encodeURIComponent(next)}`;
}

export async function signUp(_state: FormState, form: FormData): Promise<FormState> {
  const next = safeNext(text(form, "next"));
  const values = { email: text(form, "email"), displayName: text(form, "displayName") };
  const email = emailRule.safeParse(values.email);
  const displayName = displayNameRule.safeParse(values.displayName);
  const password = passwordRule.safeParse(text(form, "password"));
  if (!email.success || !displayName.success || !password.success) {
    return {
      values,
      errors: {
        ...(!displayName.success && { displayName: WRONG.displayName }),
        ...(!email.success && { email: WRONG.email }),
        ...(!password.success && { password: WRONG.password }),
      },
    };
  }

  const supabase = await createSupabase();
  const { data, error } = await supabase.auth.signUp({
    email: email.data,
    password: password.data,
    options: { data: { display_name: displayName.data }, emailRedirectTo: await confirmUrl(next) },
  });
  if (error) return { values, message: explainAuthError(error) };
  if (data.session) redirect(next);
  // Supabase answers the same way when the address already has an account, so nobody can probe for members.
  return { sentTo: email.data };
}

export async function resendConfirmation(_state: FormState, form: FormData): Promise<FormState> {
  const email = emailRule.safeParse(text(form, "email"));
  if (!email.success) return { message: WRONG.email };
  const supabase = await createSupabase();
  const { error } = await supabase.auth.resend({
    type: "signup",
    email: email.data,
    options: { emailRedirectTo: await confirmUrl(safeNext(text(form, "next"))) },
  });
  return error ? { message: explainAuthError(error) } : { done: "Sent again. The newest link is the one that works." };
}

export async function signIn(_state: FormState, form: FormData): Promise<FormState> {
  const values = { email: text(form, "email") };
  const email = emailRule.safeParse(values.email);
  const password = text(form, "password");
  if (!email.success || !password) {
    return {
      values,
      errors: { ...(!email.success && { email: WRONG.email }), ...(!password && { password: "Enter your password." }) },
    };
  }
  const supabase = await createSupabase();
  const { error } = await supabase.auth.signInWithPassword({ email: email.data, password });
  if (error) return { values, message: explainAuthError(error), unconfirmed: error.code === "email_not_confirmed" };
  redirect(safeNext(text(form, "next")));
}

export async function signOut() {
  const supabase = await createSupabase();
  // Only this browser. Other devices stay signed in.
  await supabase.auth.signOut({ scope: "local" });
  redirect("/");
}

export async function requestReset(_state: FormState, form: FormData): Promise<FormState> {
  const values = { email: text(form, "email") };
  const email = emailRule.safeParse(values.email);
  if (!email.success) return { values, errors: { email: WRONG.email } };
  const supabase = await createSupabase();
  const { error } = await supabase.auth.resetPasswordForEmail(email.data, {
    redirectTo: await confirmUrl("/reset-password/new"),
  });
  return error ? { values, message: explainAuthError(error) } : { sentTo: email.data };
}

/** After following a reset link, which stands in for the forgotten password. */
export async function choosePassword(_state: FormState, form: FormData): Promise<FormState> {
  await requireViewer("/account");
  const jar = await cookies();
  if (!jar.has(RECOVERY_COOKIE)) return { message: "This reset link has been used up. Ask for a new one." };
  const password = passwordRule.safeParse(text(form, "password"));
  if (!password.success) return { errors: { password: WRONG.password } };
  const supabase = await createSupabase();
  const { error } = await supabase.auth.updateUser({ password: password.data });
  if (error) return { message: explainAuthError(error) };
  jar.delete(RECOVERY_COOKIE);
  redirect("/dashboard");
}

export async function changePassword(_state: FormState, form: FormData): Promise<FormState> {
  const viewer = await requireViewer("/account");
  const current = text(form, "current");
  const password = passwordRule.safeParse(text(form, "password"));
  if (!current || !password.success) {
    return {
      errors: {
        ...(!current && { current: "Enter your current password." }),
        ...(!password.success && { password: WRONG.password }),
      },
    };
  }
  const wrong = await passwordProblem(viewer.email, current);
  if (wrong) return wrong;
  const supabase = await createSupabase();
  const { error } = await supabase.auth.updateUser({ password: password.data });
  return error ? { message: explainAuthError(error) } : { done: "Your password is changed." };
}

export async function changeName(_state: FormState, form: FormData): Promise<FormState> {
  const viewer = await requireViewer("/account");
  const values = { displayName: text(form, "displayName") };
  const displayName = displayNameRule.safeParse(values.displayName);
  if (!displayName.success) return { values, errors: { displayName: WRONG.displayName } };
  const supabase = await createSupabase();
  const { error } = await supabase.from("profiles").update({ display_name: displayName.data }).eq("id", viewer.id);
  if (error) {
    console.error("[account] name not saved:", error.message);
    return { values, message: "Your name was not saved. Try again in a minute." };
  }
  refresh();
  return { done: "Saved." };
}

export async function deleteAccount(_state: FormState, form: FormData): Promise<FormState> {
  const viewer = await requireViewer("/account");
  const current = text(form, "current");
  if (!current) return { errors: { current: "Enter your current password." } };
  const wrong = await passwordProblem(viewer.email, current);
  if (wrong) return wrong;
  const supabase = await createSupabase();
  const { error } = await supabase.rpc("delete_own_account");
  if (error) {
    console.error("[account] account not deleted:", error.message);
    return { message: "Your account was not deleted. Try again in a minute." };
  }
  // The account is gone, so only the cookies are left to clear.
  await supabase.auth.signOut({ scope: "local" });
  redirect("/sign-in?notice=deleted");
}

/** Checks a password without touching the session in this browser. */
async function passwordProblem(email: string, password: string): Promise<FormState | null> {
  const { url, key } = supabaseSettings();
  const probe = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await probe.auth.signInWithPassword({ email, password });
  if (!error) {
    await probe.auth.signOut({ scope: "local" });
    return null;
  }
  return error.code === "invalid_credentials"
    ? { errors: { current: "That is not your current password." } }
    : { message: explainAuthError(error) };
}
