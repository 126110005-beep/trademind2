import { bubbles, cameraView, card, expect, openSectors, openTerrain, settled, spread, terrain, test } from "./support";

test("touch turns the terrain, pinching zooms, and a tap shows the stock before opening it", async ({ page }) => {
  await openTerrain(page);
  const client = await page.context().newCDPSession(page);
  const box = (await terrain(page).boundingBox())!;
  const centre = { x: box.x + box.width / 2, y: box.y + box.height * 0.55 };
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", points: [number, number][]) =>
    client.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });

  const before = await cameraView(page);
  await touch("touchStart", [[centre.x - 60, centre.y]]);
  for (let i = 1; i <= 8; i += 1) await touch("touchMove", [[centre.x - 60 + i * 15, centre.y]]);
  await touch("touchEnd", []);
  await settled(page);
  expect(await cameraView(page)).not.toEqual(before);

  const start = await spread(page);
  await touch("touchStart", [[centre.x - 30, centre.y], [centre.x + 30, centre.y]]);
  for (let i = 1; i <= 8; i += 1)
    await touch("touchMove", [[centre.x - 30 - i * 8, centre.y], [centre.x + 30 + i * 8, centre.y]]);
  await touch("touchEnd", []);
  await settled(page);
  expect(await spread(page)).toBeGreaterThan(start * 1.1);

  await page.getByRole("button", { name: "Reset view" }).click();
  await settled(page);
  for (const offset of [0, 24, -24, 48]) {
    await page.touchscreen.tap(centre.x, centre.y + offset);
    if (await card(page).waitFor({ state: "visible", timeout: 1500 }).then(() => true, () => false)) break;
  }
  await expect(card(page)).toBeVisible();
  await expect(page).toHaveURL("/");
  // The camera brings the stock to a place where its card does not cover it.
  await settled(page);
  const marker = (await page.getByTestId("terrain-marker").boundingBox())!;
  expect(marker.y).toBeGreaterThan(box.y);
  expect(marker.y + marker.height).toBeLessThan((await card(page).boundingBox())!.y);
  await card(page).getByRole("link", { name: /^Open/ }).click();
  await expect(page).toHaveURL(/\/stocks\/.+/);
});

test("a vertical swipe over the terrain scrolls the page and leaves the view alone", async ({ page }) => {
  await openTerrain(page);
  const before = await cameraView(page);
  const box = (await terrain(page).boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height * 0.8];
  const client = await page.context().newCDPSession(page);
  await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let i = 1; i <= 15; i += 1)
    await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - i * 20 }] });
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(50);
  await settled(page);
  expect(await cameraView(page)).toEqual(before);
});

test("a tap on a small bubble shows its card first and opens the stock second", async ({ page }) => {
  await openSectors(page, "?sector=realty");
  const box = (await bubbles(page).boundingBox())!;
  for (const [fx, fy] of [[0.5, 0.5], [0.6, 0.55], [0.4, 0.5], [0.55, 0.4], [0.5, 0.65]]) {
    await page.touchscreen.tap(box.x + box.width * fx, box.y + box.height * fy);
    if (await card(page).waitFor({ state: "visible", timeout: 1500 }).then(() => true, () => false)) break;
  }
  await expect(card(page)).toBeVisible();
  await settled(page);
  await expect(page).toHaveURL("/sectors?sector=realty");
  await card(page).getByRole("link", { name: /^Open/ }).click();
  await expect(page).toHaveURL(/\/stocks\/.+/);
});

test("the menu opens, navigates and closes", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("navigation", { name: "Sectors" }).getByRole("link", { name: "Banks" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Banks stocks");
  await expect(page.getByRole("navigation", { name: "Sectors" })).toBeHidden();
  await page.getByLabel("Sort by").selectOption("volume");
  await expect(page.locator("tbody tr")).toHaveCount(6);
});

test("every sector is named on a narrow screen", async ({ page }) => {
  for (const width of [360, 390, 412]) {
    await page.setViewportSize({ width, height: 844 });
    await openSectors(page);
    const names = page.getByTestId("bubble-labels").locator("[data-kind=sector]");
    await expect(names).toHaveCount(8);
    for (const name of await names.all()) await expect(name, `at ${width}px`).toBeVisible();
  }
});

test("the chart controls on a stock page do not cover each other", async ({ page }) => {
  for (const width of [320, 390, 640, 768, 1024]) {
    await page.setViewportSize({ width, height: 860 });
    await page.goto("/stocks/SBIN");
    const controls = page.getByRole("region", { name: "Price history" }).locator("label, button");
    await expect(controls).toHaveCount(14);
    const boxes = await controls.evaluateAll((elements) =>
      elements.map((element) => {
        const { left, right, top, bottom } = element.getBoundingClientRect();
        // Text that does not fit sticks out without making its button wider.
        return { name: element.textContent || element.ariaLabel, left, right: Math.max(right, left + element.scrollWidth), top, bottom };
      }),
    );
    const covered = boxes.flatMap((a, i) =>
      boxes
        .slice(i + 1)
        .filter((b) => a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1)
        .map((b) => `${a.name} and ${b.name} at ${width}px`),
    );
    expect(covered).toEqual([]);
  }
});

test("the price on a stock page lines up with its date", async ({ page }) => {
  for (const width of [390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 860 });
    await page.goto("/stocks/SBIN");
    const price = await page.getByTestId("price").boundingBox();
    const status = await page.getByRole("main").getByTestId("data-status").boundingBox();
    expect(Math.abs(price!.x - status!.x), `at ${width}px`).toBeLessThanOrEqual(2);
  }
});

test("no page is wider than the screen", async ({ page }) => {
  for (const width of [320, 412, 768, 1024]) {
    await page.setViewportSize({ width, height: 860 });
    for (const path of ["/", "/dashboard", "/sectors", "/stocks", "/stocks/BAJAJ-AUTO", "/strategies", "/data", "/sign-in", "/sign-up"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.waitForTimeout(400);
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      expect(extra, `${path} at ${width}px`).toBeLessThanOrEqual(0);
    }
  }
});

test("running a test on a phone brings the result into view", async ({ page }) => {
  await page.goto("/strategies");
  const heading = page.getByRole("heading", { name: /became/ });
  await expect(heading).toBeAttached();
  await page.getByRole("button", { name: "Dip in an uptrend" }).click();
  await expect(page.getByTestId("in-words")).toContainText("RSI");
  await page.getByRole("button", { name: "Run the test" }).click();
  await expect(heading).toBeInViewport({ ratio: 1 });
  await expect(heading).toBeFocused();
});
