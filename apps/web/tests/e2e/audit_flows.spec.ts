import { expect, test, type Page } from "@playwright/test";

async function switchAccount(page: Page, currentName: string, nextName: string) {
  await page.getByRole("button", { name: new RegExp(`Account menu, ${currentName}`, "i") }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.getByRole("button", { name: new RegExp(nextName, "i") }).click();
  await expect(page).toHaveURL(/\/today/);
}

test("deep links, management rights, and mobile More finance nav work across roles without errors", async ({ page }) => {
  const pageErrors: string[] = [];
  const serverErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  page.on("response", (resp) => {
    if (resp.status() >= 500) {
      serverErrors.push(`${resp.status()} ${resp.url()}`);
    }
  });

  // 1. Finance Reviewer: Mobile More nav + Reports deep links (/people?emp, /work?date=&team, /payroll?month) + management screens
  await page.goto("/login");
  await page.getByRole("button", { name: /Neha Kapoor/i }).click();
  await expect(page).toHaveURL(/\/today/);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("navigation", { name: "Mobile navigation" }).getByRole("button", { name: "More" }).click();
  const moreSheet = page.getByRole("dialog", { name: "More" });
  await expect(moreSheet.getByRole("link", { name: "Payroll" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(moreSheet).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 800 });

  const primaryNav = page.getByRole("navigation", { name: "Primary" });
  await primaryNav.getByRole("link", { name: "Reports" }).click();
  await page.getByRole("button", { name: "Attendance Exceptions", exact: true }).click();
  await page.getByRole("link", { name: "Open", exact: true }).first().click();
  await expect(page).toHaveURL(/\/people\?emp=emp_aarav/);
  await expect(page.getByRole("heading", { name: /Aarav Sharma \(WF-008\)/i })).toBeVisible();

  await primaryNav.getByRole("link", { name: "Reports" }).click();
  await page.getByRole("button", { name: "Coverage Gaps", exact: true }).click();
  await page.getByRole("link", { name: "Open", exact: true }).first().click();
  await expect(page).toHaveURL(/\/work\?date=\d{4}-\d{2}-\d{2}&team=/);
  await expect(page.getByRole("heading", { name: "Propose a shift swap" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Team schedule" })).toBeVisible();
  const workUrl = new URL(page.url());
  await expect(page.getByLabel("Filter schedule by team")).toHaveValue(workUrl.searchParams.get("team")!);
  await expect(page.getByLabel("Filter schedule by date")).toHaveValue(workUrl.searchParams.get("date")!);

  await primaryNav.getByRole("link", { name: "Reports" }).click();
  await page.getByRole("button", { name: "Payroll Changes", exact: true }).click();
  await page.getByLabel("Report period month").fill("2026-11");
  await page.getByRole("link", { name: "Open", exact: true }).first().click();
  await expect(page).toHaveURL(/\/payroll\?month=2026-11/);
  await expect(page.getByRole("heading", { name: /Pay Run 2026-11/i })).toBeVisible();

  // Finance management panels: Bonus Cycle Settings & Salary Records
  await page.getByText("Bonus Cycle Settings", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Save cycle" }).first()).toBeVisible();
  await page.getByText("Salary Records", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Save salary" })).toBeVisible();

  // 2. HR: Non-finance mobile More excludes Payroll; People management screens & Settings read-only role notice
  await switchAccount(page, "Neha Kapoor", "Sneha Kulkarni");
  await expect(primaryNav.getByRole("link", { name: "Payroll" })).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("navigation", { name: "Mobile navigation" }).getByRole("button", { name: "More" }).click();
  await expect(moreSheet.getByRole("link", { name: "My salary statements" })).toBeVisible();
  await expect(moreSheet.getByRole("link", { name: "Payroll" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1280, height: 800 });

  await primaryNav.getByRole("link", { name: "People" }).click();
  await expect(page.getByRole("button", { name: "Add employee" })).toBeVisible();
  await page.getByRole("button", { name: "Attendance", exact: true }).click();
  await expect(page.getByRole("heading", { name: "2026 Leave Balances" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Attendance History/i })).toBeVisible();
  await expect(page.getByLabel("Inspect employee attendance")).toBeVisible();

  await page.getByRole("button", { name: "Policies", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Publish Policy Version" })).toBeVisible();
  await page.getByRole("button", { name: "View acknowledgements" }).first().click();
  await expect(page.getByText("Aarav Sharma").first()).toBeVisible();

  await primaryNav.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByText(/Only Organization Admins can view or update role assignments/i)).toBeVisible();

  // 3. Org Admin: Calendar edit, .ics link generation, role management rights, scheduled jobs trigger
  await switchAccount(page, "Sneha Kulkarni", "Raghav Menon");
  await primaryNav.getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/settings/);
  await expect(page.getByText(/demo-cal-token-aarav/)).toHaveCount(0);

  await page.getByRole("button", { name: "Generate revocable .ics link" }).click();
  await expect(page.getByRole("link", { name: "Download .ics" })).toBeVisible();

  await page.getByRole("button", { name: "Save calendar" }).click();
  await expect(page.getByRole("status").filter({ hasText: /Work calendar updated/i })).toBeVisible();

  await page.getByRole("button", { name: "Manage roles" }).first().click();
  await expect(page.getByRole("button", { name: "Save roles" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("button", { name: "Run scheduled jobs" }).click();
  await expect(page.getByRole("status").filter({ hasText: /Scheduled jobs ran for/i })).toBeVisible();

  expect(pageErrors).toEqual([]);
  expect(serverErrors).toEqual([]);
});
