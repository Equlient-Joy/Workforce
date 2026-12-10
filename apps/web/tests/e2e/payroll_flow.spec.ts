import { expect, test } from "@playwright/test";

test("two-person payroll approval finalizes December run and employee opens new statement", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: /Devendra Joshi/i }).click();
  await page.getByRole("link", { name: "Payroll", exact: true }).click();

  // Preparer cannot finalize own run
  const disabledBtn = page.getByRole("button", { name: /Reviewer required to finalize/i });
  await expect(disabledBtn).toBeDisabled();

  // Resolve unpaid leave adjustment line and follow pending attendance correction link
  const resolveBtn = page.getByRole("button", { name: "Mark resolved" });
  if (await resolveBtn.isVisible()) {
    await resolveBtn.click();
  }
  await page.getByRole("link", { name: /Open in Requests/i }).click();
  await expect(page).toHaveURL(/\/requests\?id=req_att_1/);

  // Manager approves pending attendance correction for 2026-12-08
  await page.getByRole("button", { name: /Devendra Joshi/i }).click();
  await page.getByRole("button", { name: /Sign out/i }).click();
  await page.getByRole("button", { name: /Priya Nair/i }).click();
  await page.getByRole("link", { name: "Requests", exact: true }).first().click();
  const attBtn = page.getByRole("button", { name: /Missing clock-out on 2026-12-08/i }).first();
  await expect(attBtn).toBeVisible();
  await attBtn.click();
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("approved").first()).toBeVisible();

  // Separate finance reviewer finalizes 2026-12
  await page.getByRole("button", { name: /Priya Nair/i }).click();
  await page.getByRole("button", { name: /Sign out/i }).click();
  await page.getByRole("button", { name: /Neha Kapoor/i }).click();
  await page.getByRole("link", { name: "Payroll", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Pay Run 2026-12/i })).toBeVisible();

  const finalizeBtn = page.getByRole("button", { name: "Finalize pay run" });
  await expect(finalizeBtn).toBeEnabled();
  await finalizeBtn.click();
  await expect(page.getByText("Pay run finalized.")).toBeVisible();
  const csvResp = await page.request.get("/api/v1/payroll/runs/run_2026_12/export.csv");
  expect(csvResp.status()).toBe(200);

  // Employee opens the newly finalized 2026-12 statement
  await page.getByRole("button", { name: /Neha Kapoor/i }).click();
  await page.getByRole("button", { name: /Sign out/i }).click();
  await page.getByRole("button", { name: /Aarav Sharma/i }).click();
  await expect(page).toHaveURL(/\/today/);
  await page.getByRole("button", { name: /Aarav Sharma/i }).click();
  await page.getByRole("link", { name: /My Salary Statements/i }).click();
  await expect(page.getByText(/2026-12 — Net/i)).toBeVisible();
  await page.getByRole("button", { name: "Open statement" }).first().click();
  await expect(page.getByRole("heading", { name: /Salary Statement — 2026-12/i })).toBeVisible();
  await expect(page.getByText(/Approved by Neha Kapoor/i).first()).toBeVisible();
});
