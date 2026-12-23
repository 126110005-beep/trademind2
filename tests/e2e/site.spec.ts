import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./support";

test("the main navigation reaches every page", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("link", { name: "Stocks" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Stocks" })).toBeVisible();
  await nav.getByRole("link", { name: "Dashboard" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
  await nav.getByRole("link", { name: "Sectors" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Which sectors are rising?" })).toBeVisible();
  await nav.getByRole("link", { name: "Strategies" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Strategies" })).toBeVisible();
  await nav.getByRole("link", { name: "Watchlists" }).click();
  await expect(page).toHaveURL("/sign-in?next=%2Fwatchlists");
  await nav.getByRole("link", { name: "Data" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Data and methods" })).toBeVisible();
  await nav.getByRole("link", { name: "Terrain" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("drawn as terrain");
});

test("every internal link leads somewhere", async ({ page, request }) => {
  const links = new Set<string>();
  for (const path of ["/", "/dashboard", "/sectors", "/stocks", "/stocks/RELIANCE", "/strategies", "/data", "/sign-in", "/sign-up", "/reset-password"]) {
    await page.goto(path);
    for (const href of await page.locator("a[href^='/']").evaluateAll((all) => all.map((a) => a.getAttribute("href")!)))
      links.add(href);
  }
  expect(links.size).toBeGreaterThan(20);
  for (const href of links) expect((await request.get(href)).status(), href).toBe(200);
});

test("the theme switches, survives a reload and follows to other pages", async ({ page }) => {
  await page.goto("/");
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: /light theme/i }).click();
  await expect(html).toHaveAttribute("data-theme", "light");
  const background = await html.evaluate((element) => getComputedStyle(element).backgroundColor);
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "light");
  expect(await html.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(background);
  await page.goto("/stocks");
  await expect(html).toHaveAttribute("data-theme", "light");
});

test("search opens from the keyboard and finds a stock by company name", async ({ page }) => {
  await page.goto("/stocks");
  await expect(page.getByRole("table")).toBeVisible();
  // The table is in the page before its scripts run, and a key pressed that early does nothing.
  await expect(async () => {
    await page.keyboard.press("/");
    await expect(page.getByPlaceholder("Symbol, company or sector")).toBeVisible({ timeout: 1000 });
  }).toPass();
  await page.getByPlaceholder("Symbol, company or sector").fill("infos");
  await expect(page.getByRole("option", { name: /INFY/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/stocks/INFY");
  await page.keyboard.press("Control+k");
  await expect(page.getByPlaceholder("Symbol, company or sector")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByPlaceholder("Symbol, company or sector")).toBeHidden();
});

test("the stock table sorts and filters", async ({ page }) => {
  await page.goto("/stocks");
  const rows = page.locator("tbody tr");
  await expect(rows).toHaveCount(48);
  await page.getByRole("button", { name: "Stock", exact: true }).click();
  await expect(rows.first()).toContainText("AXISBANK");
  await page.getByRole("button", { name: "Price", exact: true }).click();
  const prices = (await page.locator("tbody tr td:nth-of-type(2)").allInnerTexts()).map((text) =>
    Number(text.replace(/[^\d.]/g, "")),
  );
  expect(prices).toEqual([...prices].sort((a, b) => b - a));
  await expect(page.locator("th[aria-sort=descending]")).toHaveText("Price");

  await page.getByRole("group", { name: "Sector" }).getByText("Metals").click();
  await expect(page).toHaveURL("/stocks?sector=metal");
  await expect(rows).toHaveCount(6);
  await page.getByRole("searchbox").fill("tata");
  await expect(rows).toHaveCount(1);
  await page.getByRole("searchbox").fill("zzz");
  await page.getByRole("button", { name: "Clear the filter" }).click();
  await expect(rows).toHaveCount(6);
  await rows.first().click();
  await expect(page).toHaveURL(/\/stocks\/.+/);
});

test("a stock page has a working candlestick chart, facts and peers", async ({ page }) => {
  await page.goto("/stocks/M%26M");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mahindra & Mahindra");
  const readout = page.getByTestId("chart-readout");
  const chart = page.getByRole("slider");
  await expect(chart.locator("canvas").first()).toBeVisible();
  for (const part of ["open", "high", "low", "close", "Volume"]) await expect(readout).toContainText(part);
  const latest = await readout.innerText();

  await chart.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(readout).not.toHaveText(latest);
  const before = await readout.innerText();
  await page.keyboard.press("Home");
  await expect(readout).not.toHaveText(before);
  await page.keyboard.press("Escape");
  await expect(readout).toHaveText(latest, { useInnerText: true });

  const picture = () => chart.screenshot().then((image) => image.toString("base64"));
  // Every control redraws the chart.
  for (const press of [
    () => page.getByRole("group", { name: "Period", exact: true }).getByText("1M", { exact: true }).click(),
    () => page.getByRole("button", { name: "20-day average" }).click(),
    () => page.getByRole("group", { name: "Chart style" }).getByText("Line").click(),
    () => page.getByRole("button", { name: "Zoom out" }).click(),
    () => page.getByRole("button", { name: "Reset the chart" }).click(),
    () => page.getByRole("group", { name: "Candle length" }).getByText("Weekly").click(),
  ]) {
    await page.mouse.move(0, 0);
    const shown = await picture();
    await press();
    await page.mouse.move(0, 0);
    await expect.poll(picture).not.toBe(shown);
  }
  await expect(page.getByRole("button", { name: "20-week average" })).toBeVisible();

  await chart.hover();
  await expect(readout).not.toHaveText(latest);
  await expect(page.getByRole("region", { name: /Others in Auto/ }).getByRole("listitem")).toHaveCount(5);
});

test("the dashboard compares stocks and sectors over a chosen period", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page.getByRole("region", { name: "Indices" }).getByRole("listitem")).toHaveCount(5);
  await expect(page.getByRole("heading", { name: "Your watchlist goes here" })).toBeVisible();
  const moves = page.getByRole("region", { name: "What moved" });
  const day = await moves.innerText();
  await moves.getByText("1Y", { exact: true }).click();
  await expect(moves).not.toHaveText(day);
  await moves.getByRole("link", { name: /Banks/ }).click();
  await expect(page).toHaveURL("/sectors?sector=bank");
  await expect(page.getByRole("radio", { name: "Banks" })).toBeChecked();
});

test("the sidebar collapses and stays collapsed", async ({ page }) => {
  await page.goto("/stocks");
  const sidebar = page.getByRole("complementary");
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await expect.poll(async () => (await sidebar.boundingBox())!.width).toBeLessThan(70);
  await page.reload();
  await expect(page.getByRole("button", { name: "Expand sidebar" })).toBeVisible();
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  await sidebar.getByRole("link", { name: "Pharma" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Pharma stocks");
});

test("an unknown stock gets a helpful page", async ({ page, problems }) => {
  await page.goto("/stocks/NOTASTOCK");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("There is nothing at this address");
  problems.length = 0;
});

for (const theme of ["dark", "light"]) {
  test(`no accessibility violations in the ${theme} theme`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("theme", value), theme);
    for (const path of ["/", "/dashboard", "/sectors", "/stocks", "/stocks/RELIANCE", "/strategies", "/data", "/sign-in", "/sign-up", "/reset-password"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle", { timeout: 15_000 });
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
      expect(violations.map(({ id, nodes }) => [path, id, nodes.map(({ target, failureSummary }) => `${target}: ${failureSummary}`)])).toEqual([]);
    }
  });
}
