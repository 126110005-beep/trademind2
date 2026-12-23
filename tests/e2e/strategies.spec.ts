import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import type { BacktestReply } from "../../src/app/api/backtest/route";
import { EXAMPLES, START } from "../../src/lib/strategy/examples";
import { newAddress, signUp } from "./people";
import { expect, test } from "./support";

const results = (page: Page) => page.getByRole("region", { name: "Test results" });
const outcome = (page: Page) => results(page).getByRole("heading", { level: 2 });
const run = (page: Page) => page.getByRole("button", { name: "Run the test" }).click();
const pressed = (page: Page, group: string) => page.getByRole("group", { name: group }).locator("[aria-pressed=true]");

/** Opens the page and waits for the test that it runs by itself. */
async function open(page: Page) {
  await page.goto("/strategies");
  await expect(outcome(page)).toBeVisible();
}

test("a visitor sees a result at once, opens an example and changes it", async ({ page, request }) => {
  await open(page);
  await expect(outcome(page)).toContainText("₹5,00,000 became");

  const example = EXAMPLES[1];
  await page.getByRole("button", { name: example.name }).click();
  await expect(page.getByRole("heading", { level: 2, name: example.name })).toBeVisible();
  await expect(page.getByText(example.idea)).toBeVisible();
  const expected = (await (await request.post("/api/backtest", { data: example.strategy })).json()) as BacktestReply;
  expect(expected.counts.closed).toBeGreaterThan(20);
  const money = `₹${Math.round(expected.strategy.value).toLocaleString("en-IN")}`;
  await expect(outcome(page)).toHaveText(`₹5,00,000 became ${money}`);
  await expect(results(page).getByRole("heading", { name: `${expected.counts.closed} finished trades` })).toBeVisible();

  // Old results stay on screen, marked as such, until the new ones are there.
  await page.getByLabel("Buy rule 1: days for Highest of past days").fill("55");
  await expect(page.getByText("Changed from the example.")).toBeVisible();
  await expect(page.getByTestId("in-words")).toContainText("the highest price of the 55 days before");
  await expect(results(page).getByText("These results are from before that")).toBeVisible();
  await run(page);
  await expect(results(page).getByText("These results are from before that")).toBeHidden();
  await expect(outcome(page)).not.toHaveText(`₹5,00,000 became ${money}`);

  // Leaving and coming back loses nothing.
  await page.reload();
  await expect(page.getByLabel("Buy rule 1: days for Highest of past days")).toHaveValue("55");
});

test("the menus only offer comparisons that make sense, and wrong numbers are explained", async ({ page }) => {
  await open(page);
  const right = page.getByLabel("Buy rule 1: compared with");
  await expect(right.getByRole("option")).toHaveText([
    "Average price (SMA)", "Weighted average (EMA)", "Highest of past days", "Lowest of past days", "Upper Bollinger band", "Lower Bollinger band",
  ]);
  const left = page.getByLabel("Buy rule 1: what to look at");
  await left.selectOption({ label: "MACD" });
  await right.selectOption({ label: "Zero" });
  await expect(page.getByTestId("in-words")).toContainText("its MACD crosses above zero");
  await left.selectOption({ label: "RSI" });
  await page.getByLabel("Buy rule 1: comparison").selectOption({ label: "is below" });

  const number = page.getByLabel("Buy rule 1: number to compare with");
  await number.fill("130");
  await expect(page.getByText("0 to 100")).toBeVisible();
  await run(page);
  await expect(page.getByText("Some fields need another value")).toBeVisible();
  await expect(number).toBeFocused();
  await number.fill("40");
  await expect(page.getByText("Some fields need another value")).toBeHidden();

  // Without any way out there is nothing to test.
  await page.getByRole("button", { name: "Remove sell rule 1" }).click();
  await expect(page.getByText("Add a rule or tick a limit")).toBeVisible();
  await page.getByLabel("Time limit", { exact: true }).check();
  await page.getByLabel("Time limit, number").fill("10");
  await page.getByLabel("Starting money").fill("2,50,000");
  await page.getByRole("radio", { name: "2 years" }).check({ force: true });
  await expect(page.getByTestId("in-words")).toHaveText(
    "Buys a stock when its 14-day RSI is below 40. Sells after 10 trading days. Holds up to 5 of all 48 stocks, starting with ₹2,50,000.",
  );
  await run(page);
  await expect(outcome(page)).toContainText("₹2,50,000 became");
  await expect(results(page).getByText("From 23 Dec 2024 to 23 Dec 2026")).toBeVisible();
  await expect(results(page).getByText("Time limit").first()).toBeVisible();
});

test("a strategy can be limited to a sector or to chosen stocks", async ({ page }) => {
  await open(page);
  await page.getByRole("radio", { name: "One sector" }).check({ force: true });
  await page.getByLabel("Sector", { exact: true }).selectOption({ label: "IT" });
  await run(page);
  const traded = results(page).getByRole("region", { name: "Stock by stock" }).getByRole("rowheader");
  await expect(traded).toHaveCount(6);
  await expect(results(page).getByRole("link", { name: "INFY" }).first()).toBeVisible();

  await page.getByRole("radio", { name: "My choice" }).check({ force: true });
  const search = page.getByRole("dialog").getByPlaceholder("Symbol, company or sector");
  await search.fill("reliance");
  await page.keyboard.press("Enter");
  await search.fill("state bank");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await run(page);
  await expect(traded).toHaveCount(2);
  await expect(page.getByTestId("in-words")).toContainText("Holds up to 5 of SBIN and RELIANCE");
});

test("the growth chart can be read with the keyboard and the pointer", async ({ page }) => {
  await open(page);
  const chart = page.getByRole("slider", { name: /Growth of the money/ });
  const readout = page.getByTestId("growth-readout");
  await expect(readout).toContainText("23 Dec 2026");
  await chart.focus();
  await page.keyboard.press("Home");
  await expect(readout).toContainText("23 Dec 2022");
  await expect(readout).toContainText("₹5,00,000");
  await page.keyboard.press("ArrowRight");
  await expect(chart).toHaveAttribute("aria-valuetext", /^26 Dec 2022: strategy ₹5,00,000/);
  const box = (await chart.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 50);
  await expect(readout).toContainText(/Dec 2024/);
});

test("strategies are kept in an account", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Golden cross" }).click();
  await page.getByLabel("Stop-loss", { exact: true }).check();
  await expect(page.getByRole("link", { name: "Sign in to save" })).toHaveAttribute("href", "/sign-in?next=%2Fstrategies");

  // What was built before signing up is still there afterwards.
  await signUp(page, newAddress(), "/strategies");
  await expect(outcome(page)).toBeVisible();
  await expect(page.getByLabel("Stop-loss, number")).toHaveValue("8");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const name = page.getByRole("dialog").getByLabel("Name");
  await expect(name).toHaveValue("Golden cross");
  await name.fill("Careful cross");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Careful cross" })).toBeVisible();
  await expect(pressed(page, "Your strategies")).toHaveText("Careful cross");

  await page.getByLabel("Stop-loss, number").fill("12");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("button", { name: "Save changes" })).toBeHidden();
  await page.getByRole("button", { name: "20-day breakout" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await name.fill("careful CROSS");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog").getByText("You already have a strategy with that name.")).toBeVisible();
  await name.fill("Breakout");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(pressed(page, "Your strategies")).toHaveText("Breakout");

  await page.reload();
  await page.getByRole("button", { name: "Careful cross" }).click();
  await expect(page.getByLabel("Stop-loss, number")).toHaveValue("12");
  await page.getByRole("button", { name: "Rename" }).click();
  await name.fill("Slow cross");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Slow cross" })).toBeVisible();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete strategy" }).click();
  await expect(page.getByRole("group", { name: "Your strategies" }).getByRole("button")).toHaveText(["Breakout"]);
  await expect(page.getByRole("heading", { level: 2, name: "New strategy" })).toBeVisible();
  await expect(page.getByLabel("Stop-loss, number")).toHaveValue("12");
});

test("a failed test can be tried again", async ({ page, problems }) => {
  let broken = true;
  await page.route("/api/backtest", (route) => (broken ? route.abort() : route.continue()));
  await page.goto("/strategies");
  await expect(page.getByText("The test did not run.")).toBeVisible();
  broken = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(outcome(page)).toContainText("became");
  // The browser reports the failed request itself.
  problems.length = 0;
});

test("the test refuses what is not a complete strategy", async ({ request }) => {
  const post = async (data: unknown) => (await request.post("/api/backtest", { data: data as string })).status();
  expect(await post(START)).toBe(200);
  expect(await post({ ...START, positions: 0 })).toBe(400);
  expect(await post({ ...START, sell: { join: "any", rules: [] } })).toBe(400);
  expect(await post({ ...START, note: "x".repeat(20_000) })).toBe(400);
  expect(await post("not json")).toBe(400);
  expect((await request.get("/api/backtest")).status()).toBe(405);
});

for (const theme of ["dark", "light"]) {
  test(`strategies have no accessibility violations in the ${theme} theme`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("theme", value), theme);
    const check = async (what: string) => {
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
      expect(violations.map(({ id, nodes }) => [what, id, nodes.map(({ target, failureSummary }) => `${target}: ${failureSummary}`)])).toEqual([]);
    };
    await open(page);
    await page.getByRole("button", { name: "20-day breakout" }).click();
    await page.getByText("Trading costs", { exact: true }).click();
    await page.getByLabel("Buy rule 1: days for Highest of past days").fill("1");
    await page.waitForTimeout(500);
    await check("the page with a mistake");
    await page.getByRole("button", { name: "Explain the terms" }).click();
    await check("the explanations");
    await page.keyboard.press("Escape");
    await page.getByRole("radio", { name: "My choice" }).check({ force: true });
    await check("the stock menu");
  });
}
