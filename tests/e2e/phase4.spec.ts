import { expect, test } from "./support";
import { EXAMPLES } from "../../src/lib/strategy/examples";
import { newAddress, signUp } from "./people";

test("the public scanner runs a saved example and rejects an incomplete strategy", async ({ page, request }) => {
  await page.goto("/scanner");
  const results = page.getByRole("region", { name: "Matches" });
  await expect(page.getByRole("heading", { name: "Matches" })).toBeVisible();
  await expect(results.getByText(/^\d+ match(?:es)?$/)).toBeVisible();

  const example = EXAMPLES[1];
  const reply = await (await request.post("/api/scanner", { data: example.strategy })).json();
  expect(reply.matches).toBeInstanceOf(Array);
  await page.getByRole("button", { name: example.name }).click();
  await expect(results.getByText(new RegExp(`^${reply.matches.length} match(?:es)?$`))).toBeVisible();
  expect((await request.post("/api/scanner", { data: { ...example.strategy, positions: 0 } })).status()).toBe(400);
});

test("paper orders and alerts use the account's simulated ledger", async ({ page }) => {
  await signUp(page, newAddress(), "/paper");
  await expect(page.getByRole("heading", { name: "Paper trading" })).toBeVisible();
  await expect(page.getByText("Simulated cash", { exact: true })).toBeVisible();

  await page.getByLabel("Stock", { exact: true }).selectOption("TCS");
  await page.getByLabel("Shares", { exact: true }).fill("1");
  await page.getByRole("button", { name: "Place simulated buy" }).click();
  await expect(page.getByText(/Simulated buy recorded for TCS/)).toBeVisible();
  await expect(page.getByRole("rowheader", { name: "TCS" }).first()).toBeVisible();

  await page.getByRole("radio", { name: "Simulated sell" }).check({ force: true });
  await page.getByLabel("Shares", { exact: true }).fill("999");
  await page.getByRole("button", { name: "Place simulated sell" }).click();
  await expect(page.getByText("You do not hold that many simulated shares to sell.")).toBeVisible();

  await page.goto("/alerts");
  await page.getByLabel("Stock", { exact: true }).selectOption("TCS");
  await page.getByLabel("Alert direction").selectOption("above");
  await page.getByLabel("Target price").fill("0.01");
  await page.getByRole("button", { name: "Create alert" }).click();
  await expect(page.getByText("Alert created for TCS.")).toBeVisible();
  await expect(page.getByText("triggered", { exact: true })).toBeVisible();
  await expect(page.getByText(/Triggered at/)).toBeVisible();
});
