"use client";

import { useActionState } from "react";
import { changeName, changePassword, deleteAccount, signOut } from "@/lib/account/auth-actions";
import type { FormState } from "@/lib/account/form";
import { NAME_MAX, PASSWORD_MIN } from "@/lib/account/rules";
import { Field, Notice, PasswordField, SubmitButton, useFirstProblem } from "./form-parts";

const layout = "grid max-w-md justify-items-start gap-5 [&>div]:w-full";

/** Password managers use this to know which login a password belongs to. */
const Username = ({ email }: { email: string }) => (
  <input type="text" name="username" autoComplete="username" value={email} readOnly hidden />
);

function Outcome({ state }: { state: FormState }) {
  if (state.message) return <Notice tone="problem">{state.message}</Notice>;
  return state.done ? <Notice tone="good">{state.done}</Notice> : null;
}

export function SignOutForm() {
  return (
    <form action={signOut}>
      <SubmitButton busy="Signing out…" look="quiet">
        Sign out
      </SubmitButton>
    </form>
  );
}

export function NameForm({ name }: { name: string }) {
  const [state, action] = useActionState<FormState, FormData>(changeName, {});
  const form = useFirstProblem(state);
  return (
    <form ref={form} action={action} noValidate className={layout}>
      <Field
        label="Your name"
        name="displayName"
        autoComplete="name"
        maxLength={NAME_MAX}
        defaultValue={state.values?.displayName ?? name}
        error={state.errors?.displayName}
      />
      <SubmitButton busy="Saving…">Save name</SubmitButton>
      <Outcome state={state} />
    </form>
  );
}

export function PasswordForm({ email }: { email: string }) {
  const [state, action] = useActionState<FormState, FormData>(changePassword, {});
  const form = useFirstProblem(state);
  return (
    <form ref={form} action={action} noValidate className={layout}>
      <Username email={email} />
      <PasswordField
        label="Current password"
        name="current"
        autoComplete="current-password"
        error={state.errors?.current}
      />
      <PasswordField
        label="New password"
        name="password"
        autoComplete="new-password"
        error={state.errors?.password}
        hint={`At least ${PASSWORD_MIN} characters.`}
      />
      <SubmitButton busy="Changing…">Change password</SubmitButton>
      <Outcome state={state} />
    </form>
  );
}

export function DeleteForm({ email }: { email: string }) {
  const [state, action] = useActionState<FormState, FormData>(deleteAccount, {});
  const form = useFirstProblem(state);
  return (
    <form ref={form} action={action} noValidate className={layout}>
      <Username email={email} />
      <PasswordField
        label="Your password, to confirm"
        name="current"
        autoComplete="current-password"
        error={state.errors?.current}
      />
      <SubmitButton busy="Deleting…" look="danger">
        Delete my account
      </SubmitButton>
      <Outcome state={state} />
    </form>
  );
}
