import { cameraView, card, cardSymbol, expect, findRidge, openTerrain, settled, spread, terrain, test } from "./support";

test("dragging turns the terrain and reset brings it back", async ({ page }) => {
  await openTerrain(page);
  const before = await cameraView(page);
  const box = (await terrain(page).boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height * 0.6];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 240, y - 40, { steps: 8 });
  await page.mouse.up();
  await settled(page);
  const turned = await cameraView(page);
  expect(turned).not.toEqual(before);
  // A drag is not a click.
  await expect(page).toHaveURL("/");

  await page.getByRole("button", { name: "Reset view" }).click();
  await settled(page);
  const after = await cameraView(page);
  for (const [label, at] of Object.entries(before)) {
    expect(Math.abs(after[label].x - at.x)).toBeLessThan(4);
    expect(Math.abs(after[label].y - at.y)).toBeLessThan(4);
  }
});

test("buttons turn and zoom, Ctrl + scroll zooms, plain scroll moves the page", async ({ page }) => {
  await openTerrain(page);
  const start = await spread(page);
  await page.getByRole("button", { name: "Zoom in" }).click();
  await settled(page);
  const closer = await spread(page);
  expect(closer).toBeGreaterThan(start * 1.1);
  await page.getByRole("button", { name: "Zoom out" }).click();
  await settled(page);
  expect(await spread(page)).toBeLessThan(closer);

  const before = await cameraView(page);
  await page.getByRole("button", { name: "Turn left" }).click();
  await settled(page);
  expect(await cameraView(page)).not.toEqual(before);

  await page.getByRole("button", { name: "Reset view" }).click();
  await settled(page);
  await page.mouse.move(700, 560);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -300);
  await page.keyboard.up("Control");
  await settled(page);
  expect(await spread(page)).toBeGreaterThan(start * 1.03);
  expect(await page.evaluate(() => scrollY)).toBe(0);

  await page.mouse.wheel(0, 400);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(200);
});

test("the view can be moved with the hand tool", async ({ page }) => {
  await openTerrain(page);
  const before = await cameraView(page);
  const hand = page.getByRole("button", { name: "Drag to move" });
  await hand.click();
  await expect(hand).toHaveAttribute("aria-pressed", "true");
  await page.mouse.move(700, 560);
  await page.mouse.down();
  await page.mouse.move(820, 560, { steps: 6 });
  await page.mouse.up();
  await settled(page);
  const after = await cameraView(page);
  // Moving shifts every label the same way; turning would not.
  const shifts = Object.keys(before).map((label) => after[label].x - before[label].x);
  expect(Math.min(...shifts)).toBeGreaterThan(50);
});

test("hovering shows the details and clicking opens the stock", async ({ page }) => {
  await openTerrain(page);
  const at = await findRidge(page);
  await expect(card(page)).toContainText("₹");
  await expect(card(page)).toContainText("%");
  await expect(card(page)).toContainText("Shares");
  await expect(card(page)).toContainText("Market cap (est.)");
  await expect(card(page)).toContainText("Delayed", { ignoreCase: true });
  const symbol = (await cardSymbol(page).innerText()).trim();
  await page.mouse.click(at.x + 1, at.y);
  await expect(page).toHaveURL(`/stocks/${encodeURIComponent(symbol)}`);
  await expect(page.locator("header .ticker").first()).toHaveText(symbol);

  // The scene has to come back after leaving it.
  await page.goBack();
  await expect(page.locator("[data-ready=true] canvas")).toBeVisible();
  await settled(page);
  await findRidge(page);
});

test("sector, metric and period change what is drawn", async ({ page }) => {
  await openTerrain(page);
  const labels = page.getByTestId("terrain-labels");
  const legend = page.getByTestId("legend");
  await page.getByRole("group", { name: "Sector" }).getByText("Pharma").click();
  await expect(labels).toContainText("SUNPHARMA");
  await expect(labels).not.toContainText("Banks");
  await page.getByRole("group", { name: "Ridge height" }).getByText("Volume").click();
  await expect(legend).toContainText("shares traded");
  await expect(labels).toContainText("×");
  await page.getByRole("group", { name: "Ridge height" }).getByText("Market cap").click();
  await expect(legend).toContainText("market cap");
  await expect(labels).toContainText("lakh cr");
  await page.getByRole("group", { name: "Ridge height" }).getByText("% change").click();
  const year = await legend.innerText();
  await page.getByRole("group", { name: "Period", exact: true }).getByText("1M", { exact: true }).click();
  await expect(legend).not.toHaveText(year);
  await settled(page);

  // A sector's name on the terrain is a shortcut to that sector.
  await page.getByRole("group", { name: "Sector" }).getByText("All").click();
  await settled(page);
  await labels.getByText("Pharma").click();
  await expect(page.getByRole("radio", { name: "Pharma" })).toBeChecked();
});

test("everything works from the keyboard", async ({ page }) => {
  await openTerrain(page);
  await terrain(page).focus();
  await page.keyboard.press("ArrowUp");
  await expect(card(page)).toBeVisible();
  const first = await cardSymbol(page).innerText();
  await page.keyboard.press("ArrowUp");
  await expect(cardSymbol(page)).not.toHaveText(first);
  const latest = await card(page).innerText();
  await page.keyboard.press("ArrowLeft");
  await expect(card(page)).not.toHaveText(latest);
  await expect(page.locator("[aria-live=polite]")).toContainText("₹");

  const start = await spread(page);
  await page.keyboard.press("+");
  await settled(page);
  expect(await spread(page)).toBeGreaterThan(start * 1.1);
  await page.keyboard.press("]");
  await page.keyboard.press("0");
  await expect(card(page)).toBeHidden();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/stocks\/.+/);
});

test("the flat view shows the same data and is remembered", async ({ page }) => {
  await openTerrain(page);
  await page.getByRole("group", { name: "View" }).getByText("2D").click();
  await expect(page.locator("canvas")).toHaveCount(0);
  const link = page.getByRole("link", { name: /RELIANCE/ }).first();
  await expect(link).toBeVisible();
  await page.reload();
  await expect(page.getByRole("radio", { name: "2D heat map" })).toBeChecked();
  await link.click();
  await expect(page).toHaveURL("/stocks/RELIANCE");
});

test("full window mode opens, zooms with plain scrolling and closes with Escape", async ({ page }) => {
  await openTerrain(page);
  await page.getByRole("button", { name: "Fill the window" }).click();
  await settled(page);
  const box = (await terrain(page).boundingBox())!;
  expect(box.height).toBeGreaterThan(890);
  const start = await spread(page);
  await page.mouse.move(700, 560);
  await page.mouse.wheel(0, -300);
  await settled(page);
  expect(await spread(page)).toBeGreaterThan(start * 1.03);
  await terrain(page).focus();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Fill the window" })).toBeVisible();
});

test("reduced motion moves the camera at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openTerrain(page);
  await page.getByRole("button", { name: "Turn right" }).click();
  await page.waitForTimeout(250);
  const soon = await cameraView(page);
  await page.waitForTimeout(900);
  expect(await cameraView(page)).toEqual(soon);
});

test("without WebGL the page falls back to the flat view", async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto("/");
  await expect(page.getByText("This browser has no WebGL 2")).toBeVisible();
  await expect(page.getByRole("link", { name: /RELIANCE/ }).first()).toBeVisible();
});

test("a failed load can be retried", async ({ page, problems }) => {
  await page.route("**/api/market/terrain", (route) => route.fulfill({ status: 500, body: "" }));
  await page.goto("/");
  await expect(page.getByText("Market data didn't load")).toBeVisible();
  await page.unroute("**/api/market/terrain");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTestId("legend")).toContainText("price change since");
  // The browser itself logs the failed request.
  problems.length = 0;
});
