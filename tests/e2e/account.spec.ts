import AxeBuilder from "@axe-core/playwright";
import type { APIRequestContext, Page } from "@playwright/test";
import { expect, test } from "./support";

const SUPABASE = "http://127.0.0.1:54322";
const PASSWORD = "correct horse 9";
let people = 0;
const newAddress = () => `person${Date.now()}-${(people += 1)}@example.test`;

/** The link in the newest email to this address. */
async function newestLink(request: APIRequestContext, address: string): Promise<string> {
  const response = await request.get(`${SUPABASE}/mailbox?to=${encodeURIComponent(address)}`);
  expect(response.status()).toBe(200);
  return ((await response.json()) as { link: string }).link;
}

const password = (page: Page, label = "Password") => page.getByRole("textbox", { name: label, exact: true });

async function signUp(page: Page, address: string, next = "/watchlists") {
  await page.goto(`/sign-up?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Your name").fill("Asha Rao");
  await page.getByLabel("Email").fill(address);
  await password(page).fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("We sent an email to")).toBeVisible();
  await page.goto(await newestLink(page.request, address));
  await expect(page).toHaveURL(next);
}

async function signIn(page: Page, address: string, secret = PASSWORD) {
  await page.getByLabel("Email").fill(address);
  await password(page).fill(secret);
  await page.getByRole("button", { name: "Sign in" }).click();
}

const signOut = async (page: Page) => {
  await page.goto("/account");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("banner").getByRole("link", { name: "Sign in" })).toBeVisible();
};

test("signing up, confirming, signing out and in again", async ({ page }) => {
  const address = newAddress();
  await page.goto("/watchlists");
  await expect(page).toHaveURL("/sign-in?next=%2Fwatchlists");

  await page.goto("/sign-up");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Enter an email address")).toBeVisible();
  await expect(page.getByLabel("Your name")).toBeFocused();

  await signUp(page, address);
  await expect(page.getByRole("heading", { name: "My watchlist" })).toBeVisible();
  // Scripts on the page cannot reach the session.
  expect(await page.evaluate(() => document.cookie)).not.toContain("trademind-auth");
  // Signed-in people have no use for the sign-in page.
  await page.goto("/sign-in");
  await expect(page).toHaveURL("/dashboard");

  await signOut(page);
  await page.goto("/account");
  await expect(page).toHaveURL("/sign-in?next=%2Faccount");
  await signIn(page, address, "not the password");
  await expect(page.getByText("don't match an account")).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveValue(address);
  await signIn(page, address);
  await expect(page).toHaveURL("/account");
  await expect(page.getByLabel("Your name")).toHaveValue("Asha Rao");
});

test("a confirmation link opened in another browser confirms without signing in", async ({ page, browser }) => {
  const address = newAddress();
  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill("Ravi");
  await page.getByLabel("Email").fill(address);
  await password(page).fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("We sent an email to")).toBeVisible();
  const link = await newestLink(page.request, address);

  // Before the link is used, signing in explains what is missing and offers a new email.
  await page.goto("/sign-in");
  await signIn(page, address);
  await expect(page.getByText("Confirm your email address first")).toBeVisible();

  const other = await browser.newPage();
  await other.goto(link);
  await expect(other).toHaveURL("/sign-in?notice=confirmed#form");
  await expect(other.getByText("Your email address is confirmed")).toBeVisible();
  // A link works once.
  await other.goto(link);
  await expect(other.getByText("That link has expired or was already used")).toBeVisible();
  await signIn(other, address);
  await expect(other).toHaveURL("/dashboard");
  await other.close();
});

test("the confirmation email can be sent again", async ({ page }) => {
  const address = newAddress();
  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill("Meera");
  await page.getByLabel("Email").fill(address);
  await password(page).fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  // Asking twice in a row is refused with the real reason. The wait is a second here and a minute on the hosted service.
  const again = page.getByRole("button", { name: "Send it again" });
  await again.click();
  await expect(page.getByText("We sent an email to that address a moment ago")).toBeVisible();
  await page.waitForTimeout(1200);
  await again.click();
  await expect(page.getByText("Sent again")).toBeVisible();
  await page.goto(await newestLink(page.request, address));
  await expect(page).toHaveURL("/dashboard");
  await expect(page.getByRole("link", { name: "Your account" })).toBeVisible();
});

test("a forgotten password can be replaced once per link", async ({ page }) => {
  const address = newAddress();
  await signUp(page, address);
  await signOut(page);
  await page.goto("/reset-password");
  await page.getByLabel("Email").fill(address);
  await page.getByRole("button", { name: "Send the link" }).click();
  await expect(page.getByText("We sent an email to")).toBeVisible();
  const link = await newestLink(page.request, address);
  await page.goto(link);
  await expect(page).toHaveURL("/reset-password/new");
  await password(page, "New password").fill("short");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page.getByText("Use at least 8 characters")).toBeVisible();
  await password(page, "New password").fill("a brand new one 7");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page).toHaveURL("/dashboard");

  // A signed-in person cannot use this page to skip the current password.
  await page.goto("/reset-password/new");
  await expect(page).not.toHaveURL("/reset-password/new");

  await signOut(page);
  await page.goto("/sign-in");
  await signIn(page, address);
  await expect(page.getByText("don't match an account")).toBeVisible();
  await signIn(page, address, "a brand new one 7");
  await expect(page).toHaveURL("/dashboard");
});

test("lists can be made, filled, renamed and deleted", async ({ page }) => {
  await signUp(page, newAddress());
  await page.getByRole("button", { name: "Add stocks" }).click();
  const search = page.getByRole("dialog").getByPlaceholder("Symbol, company or sector");
  for (const query of ["reliance", "infosys"]) {
    await search.fill(query);
    await page.keyboard.press("Enter");
  }
  await page.keyboard.press("Escape");
  const rows = page.locator("tbody tr");
  await expect(rows).toHaveCount(2);

  await page.getByRole("button", { name: "New list" }).click();
  await page.getByLabel("List name").fill("my WATCHLIST");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("dialog").getByText(/already/)).toBeVisible();
  await page.getByLabel("List name").fill("Banks to watch");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Banks to watch" })).toBeVisible();

  await page.getByRole("button", { name: "Rename this list" }).click();
  await page.getByLabel("List name").fill("Lenders");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Lenders" })).toBeVisible();

  await page.goto("/stocks/SBIN");
  await page.getByRole("button", { name: "Watch", exact: true }).click();
  await page.getByLabel("Lenders").check();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Watching" })).toBeVisible();

  await page.goto("/dashboard");
  await expect(page.getByText("RELIANCE").first()).toBeVisible();

  await page.goto("/watchlists");
  await page.getByRole("navigation", { name: "Your lists" }).getByText("Lenders").click();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("SBIN");
  await rows.getByRole("button", { name: /Remove/ }).click();
  await expect(rows).toHaveCount(0);
  await page.getByRole("button", { name: "Delete this list" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Delete/ }).click();
  await expect(page.getByRole("heading", { name: "Lenders" })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "My watchlist" })).toBeVisible();
  await expect(rows).toHaveCount(2);
});

test("account details can be changed and the account deleted", async ({ page }) => {
  const address = newAddress();
  await signUp(page, address, "/account");
  await page.getByLabel("Your name").fill("Asha R.");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Your name")).toHaveValue("Asha R.");

  await password(page, "Current password").fill("wrong one here");
  await password(page, "New password").fill("another good one 3");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("That is not your current password")).toBeVisible();
  await password(page, "Current password").fill(PASSWORD);
  await password(page, "New password").fill("another good one 3");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("Your password is changed")).toBeVisible();

  await password(page, "Your password, to confirm").fill(PASSWORD);
  await page.getByRole("button", { name: "Delete my account" }).click();
  await expect(page.getByText("That is not your current password")).toBeVisible();
  await password(page, "Your password, to confirm").fill("another good one 3");
  await page.getByRole("button", { name: "Delete my account" }).click();
  await expect(page.getByText("Your account and everything in it are deleted")).toBeVisible();
  await signIn(page, address, "another good one 3");
  await expect(page.getByText("don't match an account")).toBeVisible();
});

test("the database only gives people their own rows", async ({ request }) => {
  const key = "sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH";
  const join = async () => {
    const email = newAddress();
    await request.post(`${SUPABASE}/auth/v1/signup`, { headers: { apikey: key }, data: { email, password: PASSWORD } });
    const token = new URL(await newestLink(request, email)).searchParams.get("token");
    const verified = await request.post(`${SUPABASE}/auth/v1/verify`, { headers: { apikey: key }, data: { type: "signup", token_hash: token } });
    const { access_token } = (await verified.json()) as { access_token: string };
    return { apikey: key, authorization: `Bearer ${access_token}` };
  };
  const [asha, ravi] = [await join(), await join()];
  const lists = async (headers: Record<string, string>) =>
    (await (await request.get(`${SUPABASE}/rest/v1/watchlists?select=id,name`, { headers })).json()) as { id: string }[];
  const [mine] = await lists(asha);
  const [theirs] = await lists(ravi);
  expect(await lists(asha)).toHaveLength(1);
  expect(mine.id).not.toBe(theirs.id);

  // Reading, renaming, filling or deleting someone else's list does nothing.
  const other = `${SUPABASE}/rest/v1/watchlists?id=eq.${theirs.id}`;
  await request.patch(other, { headers: asha, data: { name: "Taken" } });
  await request.delete(other, { headers: asha });
  const added = await request.post(`${SUPABASE}/rest/v1/watchlist_stocks`, { headers: asha, data: { watchlist_id: theirs.id, symbol: "TCS" } });
  expect(added.ok()).toBe(false);
  expect(await lists(ravi)).toEqual([{ id: theirs.id, name: "My watchlist" }]);

  // Without signing in there is nothing to see. The local database grants every role every right when it starts, so
  // only row level security is tested here. tests/unit/database.test.ts tests that signed-out visitors have no rights.
  for (const table of ["profiles", "watchlists", "watchlist_stocks"])
    expect(await (await request.get(`${SUPABASE}/rest/v1/${table}`, { headers: { apikey: key } })).json(), table).toEqual([]);
});

for (const theme of ["dark", "light"]) {
  test(`the account pages have no accessibility violations in the ${theme} theme`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("theme", value), theme);
    await signUp(page, newAddress());
    // Each page is ready once the part that needs the account or the prices is there.
    const ready = { "/watchlists": "Add stocks", "/account": "Save name", "/dashboard": "My watchlist" };
    for (const [path, text] of Object.entries(ready)) {
      await page.goto(path);
      await expect(page.getByRole("main").getByText(text).first()).toBeVisible();
      await page.waitForTimeout(500);
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
      expect(violations.map(({ id, nodes }) => [path, id, nodes.map(({ target }) => String(target))])).toEqual([]);
    }
  });
}
