import { expect, test } from "./support";
import { newAddress, signUp } from "./people";

test("a saved strategy starts with automation off and supports pause, resume and stop", async ({ page }) => {
  await signUp(page, newAddress(), "/strategies");
  await page.getByRole("button", { name: "Golden cross" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const name = page.getByRole("dialog").getByLabel("Name");
  await name.fill("Automated cross");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();

  const panel = page.getByRole("region", { name: "Daily automation for Automated cross" });
  await expect(panel).toBeVisible();
  await expect(panel.getByText("Off", { exact: true })).toBeVisible();
  await panel.getByRole("button", { name: "Enable daily automation" }).click();
  await expect(panel.getByText("Enabled", { exact: true })).toBeVisible();
  await panel.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(panel.getByText("Paused", { exact: true })).toBeVisible();
  await panel.getByRole("button", { name: "Resume", exact: true }).click();
  await expect(panel.getByText("Enabled", { exact: true })).toBeVisible();
  await panel.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(panel.getByText("Off", { exact: true })).toBeVisible();
});
