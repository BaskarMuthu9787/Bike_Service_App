import { test, expect } from "@playwright/test";

test("landing shows brand", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Chennai BikeCare").first()).toBeVisible();
});
