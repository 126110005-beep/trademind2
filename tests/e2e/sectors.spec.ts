import { bubbles, cameraView, card, cardSymbol, expect, openSectors, settled, spread, test } from "./support";
import type { Page } from "@playwright/test";

const labels = (page: Page) => page.getByTestId("bubble-labels");

/** Moves the pointer onto a bubble whose name is on show. */
async function pointAt(page: Page, symbol: string) {
  const box = (await labels(page).getByText(symbol, { exact: true }).boundingBox())!;
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.move(at.x + 1, at.y);
  await expect(cardSymbol(page)).toHaveText(symbol);
  return at;
}

test("hovering a bubble shows its details and clicking opens the stock", async ({ page }) => {
  await openSectors(page);
  const at = await pointAt(page, "RELIANCE");
  for (const text of ["₹", "%", "Market cap (est.)", "Traded a day (est.)"]) await expect(card(page)).toContainText(text);
  await expect(card(page)).toContainText("Delayed", { ignoreCase: true });
  await page.mouse.click(at.x + 1, at.y);
  await expect(page).toHaveURL("/stocks/RELIANCE");

  // The scene has to come back after leaving it.
  await page.goBack();
  await expect(page.locator("[data-ready=true] canvas")).toBeVisible();
  await settled(page);
  await pointAt(page, "RELIANCE");
});

test("dragging turns the bubbles, buttons zoom, reset brings the view back", async ({ page }) => {
  await openSectors(page);
  const before = await cameraView(page);
  const start = await spread(page);
  const box = (await bubbles(page).boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height * 0.6];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 200, y - 30, { steps: 8 });
  await page.mouse.up();
  await settled(page);
  expect(await cameraView(page)).not.toEqual(before);
  await expect(page).toHaveURL("/sectors");
  await page.getByRole("button", { name: "Reset view" }).click();
  await settled(page);
  await page.getByRole("button", { name: "Zoom in" }).click();
  await settled(page);
  expect(await spread(page)).toBeGreaterThan(start * 1.1);
  await page.getByRole("button", { name: "Reset view" }).click();
  await settled(page);
  const after = await cameraView(page);
  for (const [label, at] of Object.entries(before)) {
    expect(Math.abs(after[label].x - at.x), label).toBeLessThan(4);
    expect(Math.abs(after[label].y - at.y), label).toBeLessThan(4);
  }
});

test("a sector can be chosen in the scene, with the filter or by its address", async ({ page }) => {
  await openSectors(page);
  await labels(page).getByRole("button", { name: /Pharma/, includeHidden: true }).click();
  await expect(page).toHaveURL("/sectors?sector=pharma");
  await expect(page.getByRole("radio", { name: "Pharma" })).toBeChecked();
  await expect(labels(page)).toContainText("SUNPHARMA");
  await expect(labels(page)).not.toContainText("RELIANCE");
  await page.reload();
  await expect(page.getByRole("radio", { name: "Pharma" })).toBeChecked();
  await page.getByRole("group", { name: "Sector" }).getByText("All").click();
  await expect(page).toHaveURL("/sectors");
  await expect(labels(page)).toContainText("RELIANCE");
});

test("size and period change what is drawn", async ({ page }) => {
  await openSectors(page);
  const legend = page.getByTestId("legend");
  await expect(legend).toContainText("estimated market cap");
  const before = await cameraView(page);
  await page.getByRole("group", { name: "Bubble size" }).getByText("Value traded").click();
  await expect(legend).toContainText("shares traded");
  await settled(page);
  expect(await cameraView(page)).not.toEqual(before);
  const month = await legend.innerText();
  await page.getByRole("group", { name: "Period", exact: true }).getByText("1Y", { exact: true }).click();
  await expect(legend).not.toHaveText(month);
});

test("the bubbles work from the keyboard", async ({ page }) => {
  await openSectors(page);
  await bubbles(page).focus();
  await page.keyboard.press("ArrowRight");
  await expect(card(page)).toBeVisible();
  const first = await cardSymbol(page).innerText();
  await page.keyboard.press("ArrowRight");
  await expect(cardSymbol(page)).not.toHaveText(first);
  await expect(page.locator("[aria-live=polite]")).toContainText("₹");
  const inBanks = await cardSymbol(page).innerText();
  await page.keyboard.press("ArrowDown");
  await expect(cardSymbol(page)).not.toHaveText(inBanks);
  await page.keyboard.press("Escape");
  await expect(card(page)).toBeHidden();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/stocks\/.+/);
});

test("the flat view lists every stock with its sector", async ({ page }) => {
  await openSectors(page);
  await page.getByRole("group", { name: "View" }).getByText("2D").click();
  await expect(page.locator("canvas")).toHaveCount(0);
  const map = page.getByTestId("bubble-map");
  await expect(map.getByRole("heading", { level: 2 })).toHaveCount(8);
  await expect(map.locator("circle")).toHaveCount(48);
  await expect(map.getByRole("link")).toHaveCount(48);
  await page.reload();
  await expect(page.getByRole("radio", { name: "2D bubble map" })).toBeChecked();
  await map.getByRole("link", { name: /TCS/ }).click();
  await expect(page).toHaveURL("/stocks/TCS");
});

test("without WebGL the bubbles fall back to the flat view", async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto("/sectors");
  await expect(page.getByText("This browser has no WebGL 2")).toBeVisible();
  await expect(page.getByTestId("bubble-map").getByRole("link", { name: /RELIANCE/ })).toBeVisible();
});
