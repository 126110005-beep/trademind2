import { z } from "zod";

/** The database enforces the same lengths; checking here gives a clearer message. */
export const NAME_MAX = 60;
export const LIST_NAME_MAX = 40;
export const STRATEGY_NAME_MAX = 60;
export const PASSWORD_MIN = 8;

const line = (text: string) => text.replace(/\s+/g, " ").trim();

export const emailRule = z.string().trim().max(254).pipe(z.email());
/** bcrypt, which Supabase uses, ignores everything after 72 bytes. */
export const passwordRule = z
  .string()
  .min(PASSWORD_MIN)
  .refine((text) => new TextEncoder().encode(text).length <= 72);
export const displayNameRule = z.string().transform(line).pipe(z.string().min(1).max(NAME_MAX));
export const listNameRule = z.string().transform(line).pipe(z.string().min(1).max(LIST_NAME_MAX));
export const strategyNameRule = z.string().transform(line).pipe(z.string().min(1).max(STRATEGY_NAME_MAX));

export const WRONG = {
  email: "Enter an email address, such as name@example.com.",
  password: `Use at least ${PASSWORD_MIN} characters, and no more than 72.`,
  displayName: `Enter a name of up to ${NAME_MAX} characters.`,
  listName: `Enter a name of up to ${LIST_NAME_MAX} characters.`,
  strategyName: `Enter a name of up to ${STRATEGY_NAME_MAX} characters.`,
};

const waitFor = (seconds: number) => (seconds > 1 ? `${seconds} seconds` : "a second");

/** Turns Supabase's error codes into something a visitor can act on. */
export function explainAuthError(error: { code?: string; status?: number; message: string }): string {
  switch (error.code) {
    case "invalid_credentials":
      return "That email and password don't match an account.";
    case "email_not_confirmed":
      return "Confirm your email address first, with the link we sent you.";
    case "email_address_not_authorized":
      return "This site cannot send email to that address yet. Its owner has to connect an email service first.";
    case "email_address_invalid":
    case "validation_failed":
      return "That email address was not accepted. Check it for mistakes.";
    case "over_email_send_rate_limit": {
      // One code covers two limits: a short wait between emails to one address, and an hourly total for the site.
      const seconds = /after (\d+) seconds?/.exec(error.message)?.[1];
      return seconds
        ? `We sent an email to that address a moment ago. Wait ${waitFor(Number(seconds))} before asking for another.`
        : "This site has sent as many emails as it can for now. Try again in an hour.";
    }
    case "over_request_rate_limit":
      return "Too many attempts. Wait a few minutes, then try again.";
    case "user_already_exists":
    case "email_exists":
      return "There is already an account with that email address. Sign in instead.";
    case "weak_password":
      return "That password is too easy to guess. Use a longer one.";
    case "same_password":
      return "That is already your password. Choose a different one.";
    case "signup_disabled":
      return "New accounts are closed at the moment.";
    case "session_expired":
    case "session_not_found":
    case "refresh_token_not_found":
      return "You have been signed out. Sign in again.";
    default:
      console.error(`[account] ${error.code ?? error.status ?? "unknown"}: ${error.message}`);
      // Supabase has no code of its own for an email service that refused, such as after its password was changed.
      if (/^error sending\b/i.test(error.message)) return "We could not send you an email just now. Try again later.";
      return "The account service did not answer. Try again in a minute.";
  }
}
