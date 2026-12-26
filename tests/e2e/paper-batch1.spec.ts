import { expect, test } from "./support";
import { newAddress, signUp } from "./people";

test("batch 1 keeps limit requests, closed positions, history and risk checks visible", async ({ page }) => {
  await signUp(page, newAddress(), "/paper");
  await expect(page.getByRole("heading", { name: "Paper trading" })).toBeVisible();
  await expect(page.getByLabel("Maximum position size (₹)")).toHaveValue("25000");
  await expect(page.getByLabel("Daily loss limit (₹)")).toHaveValue("5000");

  await page.getByLabel("Stock", { exact: true }).selectOption("TCS");
  await page.getByLabel("Shares", { exact: true }).fill("1");
  await page.getByRole("button", { name: "Place simulated buy" }).click();
  await expect(page.getByText(/Simulated buy recorded for TCS/)).toBeVisible();

  await page.getByRole("radio", { name: "Simulated sell" }).check({ force: true });
  await page.getByRole("button", { name: "Place simulated sell" }).click();
  await expect(page.getByText(/Simulated sell recorded for TCS/)).toBeVisible();
  const closed = page.getByRole("region", { name: "Closed positions" });
  await expect(closed.getByRole("rowheader", { name: "TCS" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Portfolio history" }).locator("tbody tr").first()).toBeVisible();

  await page.getByRole("radio", { name: "Simulated buy" }).check({ force: true });
  await page.getByRole("radio", { name: "Limit order" }).check({ force: true });
  await page.getByLabel("Limit price").fill("0.01");
  await page.getByRole("button", { name: "Place simulated limit buy" }).click();
  await expect(page.getByText(/Simulated limit buy created for TCS/)).toBeVisible();
  const limits = page.getByRole("region", { name: "Limit orders" });
  await expect(limits.getByText("pending", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Check limits" }).click();
  await expect(page.getByText(/Limit check complete:/)).toBeVisible();

  await page.getByLabel("Maximum position size (₹)").fill("1");
  await page.getByRole("button", { name: "Save risk limits" }).click();
  await expect(page.getByText("Paper risk limits saved.")).toBeVisible();
  await page.getByRole("radio", { name: "Market order" }).check({ force: true });
  await page.getByRole("radio", { name: "Simulated buy" }).check({ force: true });
  await page.getByRole("button", { name: "Place simulated buy" }).click();
  await expect(page.getByText(/Maximum position size exceeded for TCS/)).toBeVisible();
});
