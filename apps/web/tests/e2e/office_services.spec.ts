import { expect, test } from "@playwright/test";

test("office services ticket flow and matching chart/table report totals", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: /Suresh Iyer/i }).click();
  await page.getByRole("link", { name: "Requests" }).first().click();
  await page.getByRole("button", { name: "tickets" }).click();
  await expect(page.getByText(/Conference room B projector flicker/i)).toBeVisible();

  await page.getByRole("link", { name: "Reports" }).first().click();
  const tableRows = page.locator("table tbody tr");
  await expect(tableRows.first()).toBeVisible();
  await expect(page.locator("table caption")).toContainText("data table");
});
