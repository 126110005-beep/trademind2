import { expect, test as base, type Page } from "@playwright/test";

/** Every test fails if the page logs an error or throws. */
export const test = base.extend<{ problems: string[] }>({
  problems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
      page.on("pageerror", (error) => problems.push(String(error)));
      await use(problems);
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

/** Opens a page in 3D, which slow test machines would otherwise not choose by themselves. */
async function openScene(page: Page, path: string, key: string) {
  await page.addInitScript((name) => {
    if (!localStorage.getItem(name)) localStorage.setItem(name, "3d");
  }, key);
  await page.goto(path);
  await expect(page.locator("[data-ready=true] canvas")).toBeVisible({ timeout: 30_000 });
  await settled(page);
}

export const openTerrain = (page: Page) => openScene(page, "/", "terrain-view");
export const openSectors = (page: Page, search = "") => openScene(page, `/sectors${search}`, "sectors-view");

export const bubbles = (page: Page) => page.getByRole("application", { name: /3D sector bubbles/ });
export const terrain = (page: Page) => page.getByRole("application", { name: /3D market terrain/ });
export const card = (page: Page) => page.getByTestId("info-card");

export const cardSymbol = (page: Page) => card(page).locator("p.ticker");

/** Where the camera is, read from the labels attached to the scene. */
export async function cameraView(page: Page): Promise<Record<string, { x: number; y: number }>> {
  return page.getByTestId(/-labels$/).evaluate((root) =>
    Object.fromEntries(
      [...root.children].map((element) => {
        const { m41, m42 } = new DOMMatrix(getComputedStyle(element).transform);
        return [element.textContent ?? "", { x: m41, y: m42 }];
      }),
    ),
  );
}

/** Waits until the camera has stopped moving. */
export async function settled(page: Page) {
  let last = "";
  let still = 0;
  await expect
    .poll(
      async () => {
        const now = JSON.stringify(await cameraView(page));
        still = now === last && now.length > 2 ? still + 1 : 0;
        last = now;
        return still;
      },
      { intervals: [350], timeout: 30_000 },
    )
    // Software rendering can take longer than one interval per frame.
    .toBeGreaterThan(2);
}

/** How far labels are spread: grows when zooming in. */
export async function spread(page: Page): Promise<number> {
  const view = Object.values(await cameraView(page));
  const xs = view.map(({ x }) => x);
  return Math.max(...xs) - Math.min(...xs);
}

/** Moves the pointer until it is over a ridge, and returns the place. */
export async function findRidge(page: Page) {
  const box = (await terrain(page).boundingBox())!;
  for (const [fx, fy] of [[0.5, 0.62], [0.45, 0.6], [0.55, 0.65], [0.5, 0.55], [0.4, 0.55]]) {
    const at = { x: box.x + box.width * fx, y: box.y + box.height * fy };
    await page.mouse.move(at.x, at.y);
    await page.mouse.move(at.x + 1, at.y);
    if (await card(page).waitFor({ state: "visible", timeout: 2500 }).then(() => true, () => false)) return at;
  }
  throw new Error("No ridge found under the pointer");
}
