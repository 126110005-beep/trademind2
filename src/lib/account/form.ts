/** What a form action sends back. Passwords are never echoed. */
export interface FormState {
  /** Problem that is not about a single field. */
  message?: string;
  errors?: Partial<Record<"email" | "password" | "current" | "displayName" | "confirm", string>>;
  /** What was typed, so nobody has to type it again. */
  values?: { email?: string; displayName?: string };
  /** Shown when the action worked and the page stays the same. */
  done?: string;
  /** Address a message was sent to. */
  sentTo?: string;
  /** The account exists but its email address is unconfirmed. */
  unconfirmed?: boolean;
}
