import { expect, test } from "@playwright/test";

test("deep links, management screens, and mobile finance nav work across roles without errors", async ({ page }) => {
  const pageErrors: string[] = [];
  const serverErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  page.on("response", (resp) => {
    if (resp.status() >= 500) {
      serverErrors.push(`${resp.status()} ${resp.url()}`);
    }
  });

  // 1. Finance Reviewer: Reports deep links (/people?emp=, /work?date=&team=, /payroll?month=)
  await page.goto("/login");
  await page.getByRole("button", { name: /Neha Kapoor/i }).click();
  await expect(page).toHaveURL(/\/today/);

  // Mobile nav includes Payroll for finance role
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("navigation", { name: "Mobile" }).getByRole("link", { name: "Payroll" })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });

  await page.getByRole("link", { name: "Reports" }).first().click();
  await page.getByRole("button", { name: "Attendance Exceptions" }).click();
  await page.getByRole("link", { name: "Open", exact: true }).first().click();
  await expect(page).toHaveURL(/\/people\?emp=emp_aarav/);
  await expect(page.getByRole("heading", { name: /Aarav Sharma \(WF-008\)/i })).toBeVisible();

  await page.getByRole("link", { name: "Reports" }).first().click();
  await page.getByRole("button", { name: "Coverage Gaps" }).click();
  await page.getByRole("link", { name: "Open", exact: true }).first().click();
  await expect(page).toHaveURL(/\/work\?date=.*&team=/);
  await expect(page.getByRole("heading", { name: "Propose Shift Swap" })).toBeVisible();

  await page.getByRole("link", { name: "Reports" }).first().click();
  await page.getByRole("button", { name: "Payroll Changes" }).click();
  await page.getByLabel("Report period month").fill("2026-11");
  await page.getByRole("link", { name: "Open", exact: true }).first().click();
  await expect(page).toHaveURL(/\/payroll\?month=2026-11/);
  await expect(page.getByRole("heading", { name: /Pay Run 2026-11/i })).toBeVisible();

  // Finance management screens: Salary Records, Bonus Cycle Settings, Statement Adjustments
  await expect(page.getByRole("heading", { name: "Bonus Cycle Settings" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Salary Records" })).toBeVisible();

  // 2. HR: Attendance history, Leave balances, Policy acknowledgement matrix
  await page.getByRole("button", { name: /Neha Kapoor/i }).click();
  await page.getByRole("button", { name: /Sign out/i }).click();
  await page.getByRole("button", { name: /Sneha Kulkarni/i }).click();
  await page.getByRole("link", { name: "People" }).first().click();
  await page.getByRole("button", { name: "attendance" }).click();
  await expect(page.getByRole("heading", { name: "2026 Leave Balances" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Attendance History/i })).toBeVisible();

  await page.getByRole("button", { name: "policies" }).click();
  await page.getByRole("button", { name: "View acknowledgements" }).first().click();
  await expect(page.getByText("Aarav Sharma").first()).toBeVisible();

  // 3. Org Admin: Calendar edit, .ics link generation, scheduled jobs trigger
  await page.getByRole("button", { name: /Sneha Kulkarni/i }).click();
  await page.getByRole("button", { name: /Sign out/i }).click();
  await page.getByRole("button", { name: /Raghav Menon/i }).click();
  await expect(page).toHaveURL(/\/today/);
  await page.getByRole("button", { name: /Raghav Menon/i }).click();
  await page.getByRole("link", { name: /Settings & Integrations/i }).click();
  await expect(page).toHaveURL(/\/settings/);
  await expect(page.getByText(/demo-cal-token-aarav/)).toHaveCount(0);

  await page.getByRole("button", { name: "Generate revocable .ics link" }).click();
  await expect(page.getByRole("link", { name: "Download .ics" })).toBeVisible();

  await page.getByRole("button", { name: "Save calendar" }).click();
  await expect(page.getByText("Work calendar updated.")).toBeVisible();

  await page.getByRole("button", { name: "Run scheduled jobs" }).click();
  await expect(page.getByText(/Scheduled jobs ran for/i)).toBeVisible();

  expect(pageErrors).toEqual([]);
  expect(serverErrors).toEqual([]);
});
