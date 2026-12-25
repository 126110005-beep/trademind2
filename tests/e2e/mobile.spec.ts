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
  // There is no second menu beside the page.
  await expect(page.getByRole("complementary")).toHaveCount(0);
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

/** The sector buttons on a phone. */
const sectors = (page: import("@playwright/test").Page) => page.getByRole("main").getByRole("group", { name: "Sector", exact: true });
const sector = (page: import("@playwright/test").Page, name: string) => sectors(page).getByText(name, { exact: true });

/** Nothing on the page sticks out to the right, where it could be cut off or widen the screen. */
async function expectNothingCutOff(page: import("@playwright/test").Page, what: string) {
  const spill = await page.evaluate(() => {
    const right = document.documentElement.clientWidth;
    return [...document.querySelectorAll<HTMLElement>("main *")]
      .filter((element) => {
        const box = element.getBoundingClientRect();
        return box.width > 0 && getComputedStyle(element).visibility !== "hidden" && (box.right > right + 1 || box.left < -1);
      })
      .filter((element) => !element.closest("[class*=overflow-x]"))
      .map((element) => `${element.tagName.toLowerCase()} "${(element.textContent ?? "").trim().slice(0, 24)}"`)
      .slice(0, 5);
  });
  expect(spill, what).toEqual([]);
}

test("no page is wider than the screen", async ({ page }) => {
  for (const width of [320, 412, 768, 1024]) {
    await page.setViewportSize({ width, height: 860 });
    for (const path of ["/", "/dashboard", "/sectors", "/stocks", "/stocks/BAJAJ-AUTO", "/strategies", "/data", "/sign-in", "/sign-up"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.waitForTimeout(400);
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      expect(extra, `${path} at ${width}px`).toBeLessThanOrEqual(0);
      await expectNothingCutOff(page, `${path} at ${width}px`);
    }
  }
});

test("running a test on a phone brings the result into view", async ({ page }) => {
  await page.goto("/strategies");
  const results = page.getByRole("region", { name: "Test results" });
  const heading = results.getByRole("heading", { level: 2 });
  await expect(heading).toBeAttached();
  await page.getByRole("button", { name: "Dip in an uptrend" }).click();
  await expect(page.getByTestId("in-words")).toContainText("RSI");
  await page.getByRole("button", { name: "Run the test" }).click();
  await expect(heading).toBeInViewport({ ratio: 1 });
  await expect(heading).toBeFocused();
});

test("the answer to a test is given before the form, in a few words", async ({ page }) => {
  await page.goto("/strategies");
  const summary = page.getByRole("region", { name: "Result of the last test" });
  const results = page.getByRole("region", { name: "Test results" });
  await expect(summary.getByText("₹5,00,000 became")).toBeVisible();
  // It is above the form, near the top of the page.
  const box = (await summary.boundingBox())!;
  expect(box.y + box.height).toBeLessThan(844);
  expect(box.y + box.height).toBeLessThan((await page.getByRole("form", { name: "Strategy" }).boundingBox())!.y);
  const full = await results.getByRole("heading", { level: 2 }).innerText();
  expect(full).toMatch(/^₹5,00,000 became /);
  await expect(summary.getByText("became")).toHaveText(full);

  // It follows whatever was tested last, and says so when the form has changed since.
  await page.getByRole("button", { name: "Golden cross" }).click();
  await expect(summary.getByText("became")).not.toHaveText(full);
  await page.getByLabel("Starting money").fill("1,00,000");
  await expect(page.getByRole("region", { name: "Last result, from before your changes" })).toBeVisible();
  await page.getByRole("button", { name: "Run the test" }).click();
  await expect(summary.getByText("₹1,00,000 became")).toBeVisible();

  await summary.getByRole("button", { name: "See the full result" }).click();
  await expect(results.getByRole("heading", { level: 2 })).toBeInViewport({ ratio: 1 });
  await expect(results.getByRole("heading", { level: 2 })).toBeFocused();
});

test("every sector can be chosen on a phone, and none is out of sight", async ({ page }) => {
  const names = ["All", "Banks", "IT", "Pharma", "Auto", "Energy", "FMCG", "Metals", "Realty"];
  for (const width of [320, 360, 412]) {
    await page.setViewportSize({ width, height: 844 });
    for (const path of ["/", "/sectors", "/stocks"]) {
      await page.goto(path);
      const buttons = sectors(page).locator("label");
      await expect(buttons, path).toHaveCount(9);
      expect(await buttons.locator("input").evaluateAll((all) => all.map((input) => input.getAttribute("aria-label"))), path).toEqual(
        names.map((name) => (name === "All" ? "All sectors" : name)),
      );
      const spill = await buttons.evaluateAll((all) =>
        all.flatMap((label) => {
          const box = label.getBoundingClientRect();
          // Wholly on the screen, large enough for a finger, and with room for its name.
          const fits = label.scrollWidth <= label.clientWidth + 1;
          return box.left < 0 || box.right > document.documentElement.clientWidth || box.height < 36 || !fits ? [label.textContent] : [];
        }),
      );
      expect(spill, `${path} at ${width}px`).toEqual([]);
      // Each button's name is drawn in full.
      const cut = await buttons.evaluateAll((all) =>
        all.flatMap((label) => {
          const range = document.createRange();
          range.selectNodeContents(label);
          const text = range.getBoundingClientRect();
          const box = label.getBoundingClientRect();
          return text.left < box.left - 0.5 || text.right > box.right + 0.5 ? [label.textContent] : [];
        }),
      );
      expect(cut, `${path} at ${width}px`).toEqual([]);
      await expectNothingCutOff(page, `${path} at ${width}px`);
    }
  }

  await page.goto("/stocks");
  await sector(page, "Metals").click();
  await expect(page).toHaveURL("/stocks?sector=metal");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Metals stocks");
  await expect(sectors(page).getByRole("radio", { name: "Metals" })).toBeChecked();
  await sector(page, "Realty").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Realty stocks");

  await page.goto("/sectors");
  await sector(page, "Metals").click();
  await expect(page).toHaveURL("/sectors?sector=metal");
  await expect(page.getByTestId("bubble-map").getByRole("heading", { level: 2 })).toHaveText([/^Metals/]);
  await sector(page, "All").click();
  await expect(page).toHaveURL("/sectors");
  await expect(sectors(page).getByRole("radio", { name: "All sectors" })).toBeChecked();

  await page.goto("/");
  await sector(page, "Realty").click();
  await expect(sectors(page).getByRole("radio", { name: "Realty" })).toBeChecked();
});
