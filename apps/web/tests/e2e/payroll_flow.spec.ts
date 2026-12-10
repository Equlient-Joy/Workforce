import { expect, test } from "@playwright/test";

test("two-person payroll approval and employee finalized statement view", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: /Devendra Joshi/i }).click();
  await page.getByRole("link", { name: "Payroll" }).click();

  // Preparer cannot finalize own run
  const disabledBtn = page.getByRole("button", { name: /Reviewer required to finalize/i });
  await expect(disabledBtn).toBeDisabled();

  // Resolve unpaid leave adjustment line
  const resolveBtn = page.getByRole("button", { name: "Mark resolved" });
  if (await resolveBtn.isVisible()) {
    await resolveBtn.click();
  }

  // Sign out and verify employee can open finalized 2026-11 statement
  await page.getByRole("button", { name: /Devendra Joshi/i }).click();
  await page.getByRole("button", { name: /Sign out/i }).click();
  await page.getByRole("button", { name: /Aarav Sharma/i }).click();
  await page.getByRole("button", { name: /Aarav Sharma/i }).click();
  await page.getByRole("link", { name: /My Salary Statements/i }).click();
  await expect(page.getByText(/2026-11 — Net/i)).toBeVisible();
  await page.getByRole("button", { name: "Open statement" }).first().click();
  await expect(page.getByText(/Approved by Neha Kapoor/i)).toBeVisible();
});
