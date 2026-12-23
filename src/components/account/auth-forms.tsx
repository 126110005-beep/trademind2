"use client";

import Link from "next/link";
import { useActionState, type ReactNode } from "react";
import { choosePassword, requestReset, resendConfirmation, signIn, signUp } from "@/lib/account/auth-actions";
import type { FormState } from "@/lib/account/form";
import { NAME_MAX, PASSWORD_MIN } from "@/lib/account/rules";
import { Field, Notice, PasswordField, SubmitButton, useFirstProblem } from "./form-parts";

const link = "font-medium text-accent underline-offset-4 hover:underline";
const withNext = (path: string, next: string) => (next === "/dashboard" ? path : `${path}?next=${encodeURIComponent(next)}`);

const NOTICES: Record<string, string> = {
  confirmed: "Your email address is confirmed. Sign in to continue.",
  expired: "That link has expired or was already used. Ask for a new one.",
  "other-browser": "Open the link in the same browser you asked for it in, or ask for a new one here.",
  deleted: "Your account and everything in it are deleted.",
};

function ArrivalNotice({ notice }: { notice?: string }) {
  const message = notice && NOTICES[notice];
  if (!message) return null;
  return <Notice tone={notice === "confirmed" || notice === "deleted" ? "good" : "problem"}>{message}</Notice>;
}

export function SignInForm({ next, notice }: { next: string; notice?: string }) {
  const [state, action] = useActionState<FormState, FormData>(signIn, {});
  const form = useFirstProblem(state);
  return (
    <div className="grid gap-5">
      {state.message ? <Notice tone="problem">{state.message}</Notice> : <ArrivalNotice notice={notice} />}
      {state.unconfirmed && state.values?.email && <Resend email={state.values.email} next={next} />}
      <form ref={form} action={action} noValidate className="grid gap-5">
        <input type="hidden" name="next" value={next} />
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          defaultValue={state.values?.email}
          error={state.errors?.email}
        />
        <div>
          <PasswordField label="Password" name="password" autoComplete="current-password" error={state.errors?.password} />
          <Link href="/reset-password" className={`mt-2 inline-block text-sm ${link}`}>
            Forgot your password?
          </Link>
        </div>
        <SubmitButton busy="Signing in…">Sign in</SubmitButton>
      </form>
      <p className="text-ink-2">
        New here?{" "}
        <Link href={withNext("/sign-up", next)} className={link}>
          Create an account
        </Link>
      </p>
    </div>
  );
}

export function SignUpForm({ next }: { next: string }) {
  const [state, action] = useActionState<FormState, FormData>(signUp, {});
  const form = useFirstProblem(state);
  if (state.sentTo) {
    return (
      <Sent address={state.sentTo}>
        <p>
          Follow the link in it to finish. If nothing arrives, check your spam folder. If you already have an account with
          this address,{" "}
          <Link href={withNext("/sign-in", next)} className={link}>
            sign in
          </Link>{" "}
          instead.
        </p>
        <Resend email={state.sentTo} next={next} />
      </Sent>
    );
  }
  return (
    <div className="grid gap-5">
      {state.message && <Notice tone="problem">{state.message}</Notice>}
      <form ref={form} action={action} noValidate className="grid gap-5">
        <input type="hidden" name="next" value={next} />
        <Field
          label="Your name"
          name="displayName"
          autoComplete="name"
          maxLength={NAME_MAX}
          defaultValue={state.values?.displayName}
          error={state.errors?.displayName}
          hint="Only you see it."
        />
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          defaultValue={state.values?.email}
          error={state.errors?.email}
        />
        <PasswordField
          label="Password"
          name="password"
          autoComplete="new-password"
          error={state.errors?.password}
          hint={`At least ${PASSWORD_MIN} characters.`}
        />
        <SubmitButton busy="Creating your account…">Create account</SubmitButton>
      </form>
      <p className="text-ink-2">
        Already have one?{" "}
        <Link href={withNext("/sign-in", next)} className={link}>
          Sign in
        </Link>
      </p>
    </div>
  );
}

export function ResetForm({ notice }: { notice?: string }) {
  const [state, action] = useActionState<FormState, FormData>(requestReset, {});
  const form = useFirstProblem(state);
  if (state.sentTo) {
    return (
      <Sent address={state.sentTo}>
        <p>If that address has an account, the email holds a link for choosing a new password. Open it in this browser.</p>
      </Sent>
    );
  }
  return (
    <div className="grid gap-5">
      {state.message ? <Notice tone="problem">{state.message}</Notice> : <ArrivalNotice notice={notice} />}
      <form ref={form} action={action} noValidate className="grid gap-5">
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          defaultValue={state.values?.email}
          error={state.errors?.email}
        />
        <SubmitButton busy="Sending…">Send the link</SubmitButton>
      </form>
      <p className="text-ink-2">
        Remembered it?{" "}
        <Link href="/sign-in" className={link}>
          Sign in
        </Link>
      </p>
    </div>
  );
}

export function NewPasswordForm() {
  const [state, action] = useActionState<FormState, FormData>(choosePassword, {});
  const form = useFirstProblem(state);
  return (
    <form ref={form} action={action} noValidate className="grid gap-5">
      {state.message && (
        <Notice tone="problem">
          {state.message}{" "}
          <Link href="/reset-password" className={link}>
            Send a new link
          </Link>
        </Notice>
      )}
      <PasswordField
        label="New password"
        name="password"
        autoComplete="new-password"
        error={state.errors?.password}
        hint={`At least ${PASSWORD_MIN} characters.`}
      />
      <SubmitButton busy="Saving…">Save and continue</SubmitButton>
    </form>
  );
}

function Sent({ address, children }: { address: string; children: ReactNode }) {
  return (
    <div className="grid gap-4 text-ink-2" role="status">
      <p className="text-lg text-ink">
        We sent an email to <span className="font-medium wrap-anywhere">{address}</span>.
      </p>
      {children}
    </div>
  );
}

function Resend({ email, next }: { email: string; next: string }) {
  const [state, action] = useActionState<FormState, FormData>(resendConfirmation, {});
  return (
    <form action={action} className="grid justify-items-start gap-3">
      <input type="hidden" name="email" value={email} />
      <input type="hidden" name="next" value={next} />
      <SubmitButton busy="Sending…" look="quiet">
        Send it again
      </SubmitButton>
      {state.done && <Notice tone="good">{state.done}</Notice>}
      {state.message && <Notice tone="problem">{state.message}</Notice>}
    </form>
  );
}
