import type { APIRequestContext, Page } from "@playwright/test";
import { expect } from "./support";

export const SUPABASE = "http://127.0.0.1:54322";
export const PASSWORD = "correct horse 9";
let people = 0;
export const newAddress = () => `person${Date.now()}-${(people += 1)}@example.test`;

/** The link in the newest email to this address. */
export async function newestLink(request: APIRequestContext, address: string): Promise<string> {
  const response = await request.get(`${SUPABASE}/mailbox?to=${encodeURIComponent(address)}`);
  expect(response.status()).toBe(200);
  return ((await response.json()) as { link: string }).link;
}

export const password = (page: Page, label = "Password") => page.getByRole("textbox", { name: label, exact: true });

export async function signUp(page: Page, address: string, next = "/watchlists") {
  await page.goto(`/sign-up?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Your name").fill("Asha Rao");
  await page.getByLabel("Email").fill(address);
  await password(page).fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("We sent an email to")).toBeVisible();
  await page.goto(await newestLink(page.request, address));
  await expect(page).toHaveURL(next);
}

export async function signIn(page: Page, address: string, secret = PASSWORD) {
  await page.getByLabel("Email").fill(address);
  await password(page).fill(secret);
  await page.getByRole("button", { name: "Sign in" }).click();
}

export const signOut = async (page: Page) => {
  await page.goto("/account");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("banner").getByRole("link", { name: "Sign in" })).toBeVisible();
};
