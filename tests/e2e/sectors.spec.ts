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
  // Every stock is named in its picture, once: across its own bubble, or in the column beside the bubbles.
  await expect(map.locator("[data-testid=bubble-picture] [data-name]")).toHaveCount(48);
  // The list beside the picture is what keyboards and screen readers use, and it links every stock once.
  expect(await map.getByRole("link").count()).toBe(48);
  await page.reload();
  await expect(page.getByRole("radio", { name: "2D bubble map" })).toBeChecked();
  await map.getByRole("link", { name: /TCS/ }).click();
  await expect(page).toHaveURL("/stocks/TCS");
});

test("every bubble in the flat view can be matched with its stock", async ({ page }) => {
  await openSectors(page);
  await page.getByRole("group", { name: "View" }).getByText("2D").click();
  const map = page.getByTestId("bubble-map");
  const sectors = await map.locator("li").filter({ has: page.getByTestId("bubble-picture") }).all();
  expect(sectors.length).toBe(8);
  for (const sector of sectors) {
    // A stock is named in its picture either across its own bubble or in the column beside the bubbles, once.
    const inside = await sector.locator("svg text[data-name]").evaluateAll((all) => all.map((text) => (text as SVGTextElement).dataset.name ?? ""));
    const beside = await sector.locator("[data-testid=bubble-picture] a[data-name]").evaluateAll((all) => all.map((name) => (name as HTMLElement).dataset.name ?? ""));
    const listed = await sector.locator("ul .ticker").allTextContents();
    expect([...inside, ...beside].sort()).toEqual([...listed].sort());
    expect(inside.filter((symbol) => beside.includes(symbol))).toEqual([]);
    // Names in a picture are large enough to read, and those in the column are the full size.
    const insideSizes = await sector.locator("svg text[data-name]").evaluateAll((all) => all.map((text) => parseFloat(getComputedStyle(text).fontSize)));
    const besideSizes = await sector.locator("[data-testid=bubble-picture] a[data-name]").evaluateAll((all) => all.map((name) => parseFloat(getComputedStyle(name).fontSize)));
    expect(Math.min(...insideSizes, ...besideSizes)).toBeGreaterThanOrEqual(9.5);
    for (const size of besideSizes) expect(size).toBe(12);
    // The column stands to the right of every bubble.
    const gap = await sector.evaluate((element) => {
      const pic = element.querySelector("[data-testid=bubble-picture]")!;
      const rightmost = Math.max(...[...pic.querySelectorAll("circle")].map((circle) => circle.getBoundingClientRect().right));
      const names = [...pic.querySelectorAll("a[data-name]")].map((name) => name.getBoundingClientRect().left);
      return names.length === 0 ? 1 : Math.min(...names.map((left) => left - rightmost));
    });
    expect(gap).toBeGreaterThanOrEqual(-1);
  }
});

test("without WebGL the bubbles fall back to the flat view", async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto("/sectors");
  await expect(page.getByText("This browser has no WebGL 2")).toBeVisible();
  await expect(page.getByTestId("bubble-map").getByRole("link", { name: /RELIANCE/ })).toBeVisible();
});

test("the flat view names every bubble on a phone too, and nothing overlaps", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/sectors");
  await page.getByRole("group", { name: "View" }).getByText("2D").click();
  const map = page.getByTestId("bubble-map");
  await expect(map.getByTestId("bubble-picture")).toHaveCount(8);
  await page.waitForTimeout(300);
  const faults = await map.locator("li").filter({ has: page.getByTestId("bubble-picture") }).evaluateAll((all) =>
    all.flatMap((sector) => {
      const label = sector.querySelector("h2")!.firstChild!.textContent!.trim()!;
      const pic = sector.querySelector("[data-testid=bubble-picture]")!;
      const box = pic.getBoundingClientRect();
      const listed = [...sector.querySelectorAll("ul .ticker")].map((ticker) => ticker.textContent ?? "");
      // Every stock is named once: across its own bubble, or in the column beside the bubbles.
      const named = [
        ...[...pic.querySelectorAll("svg text[data-name]")].map((text) => ({ s: (text as SVGTextElement).dataset.name!, at: text.getBoundingClientRect(), size: parseFloat(getComputedStyle(text).fontSize) })),
        ...[...pic.querySelectorAll("a[data-name]")].map((name) => ({ s: (name as HTMLElement).dataset.name!, at: name.getBoundingClientRect(), size: parseFloat(getComputedStyle(name).fontSize) })),
      ];
      const circles = [...pic.querySelectorAll("circle")].map((circle) => {
        const at = circle.getBoundingClientRect();
        const href = circle.closest("a")!.getAttribute("href")!;
        return { at, cx: (at.left + at.right) / 2, cy: (at.top + at.bottom) / 2, r: at.width / 2, s: decodeURIComponent(href.split("/").pop()!) };
      });
      const wrong: string[] = [];
      for (const symbol of listed) {
        const times = named.filter((one) => one.s === symbol).length;
        if (times === 0) wrong.push(`${label}: ${symbol} has no name`);
        if (times > 1) wrong.push(`${label}: ${symbol} is named twice`);
      }
      for (const one of named) {
        if (one.size < 9.5) wrong.push(`${label}: ${one.s} is only ${one.size}px`);
        if (one.at.left < box.left - 1 || one.at.right > box.right + 1 || one.at.top < box.top - 1 || one.at.bottom > box.bottom + 1) wrong.push(`${label}: ${one.s} is written off its picture`);
      }
      // No two names touch, and none runs into a bubble that is not its own.
      for (let i = 0; i < named.length; i += 1) {
        for (let j = i + 1; j < named.length; j += 1) {
          const a = named[i].at;
          const b = named[j].at;
          if (a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1) wrong.push(`${label}: ${named[i].s} and ${named[j].s} overlap`);
        }
      }
      for (const one of named) {
        for (const circle of circles) {
          if (circle.s === one.s) continue;
          const nx = Math.max(one.at.left, Math.min(circle.cx, one.at.right));
          const ny = Math.max(one.at.top, Math.min(circle.cy, one.at.bottom));
          if (Math.hypot(nx - circle.cx, ny - circle.cy) < circle.r - 0.5) wrong.push(`${label}: ${one.s} runs into the bubble ${circle.s}`);
        }
      }
      // The bubbles stay in the picture, too, and are large enough to see.
      for (const circle of circles) {
        if (circle.at.left < box.left - 1 || circle.at.right > box.right + 1 || circle.at.top < box.top - 1 || circle.at.bottom > box.bottom + 1) wrong.push(`${label}: a bubble sticks out`);
      }
      if (box.width < 60) wrong.push(`${label}: the picture is only ${box.width}px wide`);
      return wrong;
    }),
  );
  expect(faults).toEqual([]);
});
