import { expect, test, type Page } from "@playwright/test";

async function switchAccount(page: Page, currentName: string, nextName: string) {
  await page.getByRole("button", { name: new RegExp(`Account menu, ${currentName}`, "i") }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.getByRole("button", { name: new RegExp(nextName, "i") }).click();
  await expect(page).toHaveURL(/\/today/);
}

test("employee attendance correction & leave -> manager Today approval with coverage, URL/Escape/focus, and account switch", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByRole("button", { name: /Aarav Sharma/i }).click();
  await expect(page).toHaveURL(/\/today/);

  // Inline balances and attendance correction stay on /today
  await page.getByRole("button", { name: "View balances" }).click();
  await expect(page).toHaveURL(/\/today/);
  await expect(page.getByRole("heading", { name: /2026 Leave Balances/i })).toBeVisible();

  const fixBtn = page.getByRole("button", { name: "Fix", exact: true });
  await expect(fixBtn).toBeVisible();
  await fixBtn.click();
  await expect(page).toHaveURL(/\/today/);
  await expect(page.getByRole("button", { name: "Submit correction" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).first().click();
  await expect(fixBtn).toBeFocused();

  // Submit attendance correction with explicit date (2026-12-04, distinct from payroll's 2026-12-08)
  await fixBtn.click();
  await page.getByLabel("Missing attendance date").selectOption("2026-12-04");
  await page.getByLabel("Correction work mode").selectOption("office");
  await page.getByLabel("Clock in IST").fill("09:30");
  await page.getByLabel("Clock out IST").fill("18:30");
  await page.getByLabel("Correction reason").fill("Missed badge scan on 2026-12-04");
  await page.getByRole("button", { name: "Submit correction" }).click();
  await expect(page.getByRole("status").filter({ hasText: /Attendance correction submitted/i })).toBeVisible();

  // Mobile check-in & leave submission with explicit dates
  const checkInBtn = page.getByRole("button", { name: "Check in" });
  await expect(checkInBtn).toBeVisible();
  await checkInBtn.click();
  await expect(page.getByRole("button", { name: "Check out" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: /Checked in for today/i })).toBeVisible();

  await page.getByLabel("Start date").fill("2026-12-18");
  await page.getByLabel("End date").fill("2026-12-18");
  await page.getByRole("button", { name: "Submit leave" }).click();
  await expect(page.getByRole("status").filter({ hasText: /Leave request submitted/i })).toBeVisible();

  // Account switching in one browser context -> Manager desktop view
  await switchAccount(page, "Aarav Sharma", "Priya Nair");
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByRole("heading", { name: "Team coverage" })).toBeVisible();

  // Approve the 2026-12-04 attendance correction via Today -> row disappears -> Escape falls back to Action queue
  const attRow = page.getByRole("button", { name: /Attendance correction \(2026-12-04\)/i }).first();
  await expect(attRow).toBeVisible();
  await attRow.click();
  await expect(page).toHaveURL(/\/today\?record=request%3A/);

  const detailPanel = page.getByRole("main").getByRole("complementary");
  await expect(detailPanel.getByRole("heading", { name: /Attendance correction \(2026-12-04\)/i })).toBeVisible();
  await detailPanel.getByRole("button", { name: "Approve" }).click();
  await expect(detailPanel.getByRole("status").filter({ hasText: /Request approved/i })).toBeVisible();
  await expect(attRow).toHaveCount(0);

  await detailPanel.getByRole("link", { name: /Open in Requests/i }).focus();
  await page.keyboard.press("Escape");
  await expect(detailPanel).toHaveCount(0);
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.getByRole("heading", { name: "Action queue" })).toBeFocused();

  // Open leave request on Today -> verify coverage impact, reload persistence, Escape focus restore, and Back
  const leaveRow = page.getByRole("button", { name: /Annual leave \(2026-12-18 to 2026-12-18\)/i }).first();
  await expect(leaveRow).toBeVisible();
  await leaveRow.click();
  await expect(page).toHaveURL(/\/today\?record=request%3A/);
  await expect(detailPanel.getByText(/Coverage gap warning!/i)).toBeVisible();
  await expect(detailPanel.getByRole("link", { name: /Friday release cutover & smoke check/i })).toBeVisible();

  await page.reload();
  await expect(page).toHaveURL(/\/today\?record=request%3A/);
  await expect(detailPanel.getByText(/Coverage gap warning!/i)).toBeVisible();

  await detailPanel.getByRole("button", { name: "Close details" }).focus();
  await page.keyboard.press("Escape");
  await expect(detailPanel).toHaveCount(0);
  await expect(page).toHaveURL(/\/today$/);
  await expect(leaveRow).toBeFocused();

  await leaveRow.click();
  await expect(page).toHaveURL(/\/today\?record=request%3A/);
  await page.goBack();
  await expect(page).toHaveURL(/\/today$/);
  await expect(detailPanel).toHaveCount(0);

  // Keyboard Enter approval via Today
  await leaveRow.click();
  await expect(detailPanel.getByText(/Coverage gap warning!/i)).toBeVisible();
  const approveBtn = detailPanel.getByRole("button", { name: "Approve" });
  await approveBtn.focus();
  await approveBtn.press("Enter");
  await expect(detailPanel.getByRole("status").filter({ hasText: /Request approved/i })).toBeVisible();
  await expect(detailPanel.getByText("Approved", { exact: true }).first()).toBeVisible();

  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Requests" }).click();
  await expect(page).toHaveURL(/\/requests/);
  await page.reload();
  await expect(page.getByRole("button", { name: /Annual leave \(2026-12-18 to 2026-12-18\).*Approved/i }).first()).toBeVisible();
});

test("task status and comment update in Work persists on reload and restores focus on Escape", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/login");
  await page.getByRole("button", { name: /Aarav Sharma/i }).click();
  await expect(page).toHaveURL(/\/today/);

  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Work" }).click();
  await expect(page).toHaveURL(/\/work/);

  const taskRow = page.getByRole("button", { name: /Finalize D1 migration rollback check/i }).first();
  await expect(taskRow).toBeVisible();
  await taskRow.click();
  await expect(page).toHaveURL(/\/work\?task=task_1/);

  const detailPanel = page.getByRole("main").getByRole("complementary");
  await detailPanel.getByLabel("Task status").selectOption("blocked");
  await detailPanel.getByRole("button", { name: "Update status" }).click();
  await expect(detailPanel.getByRole("status").filter({ hasText: /Task status updated/i })).toBeVisible();
  await expect(detailPanel.getByText("Blocked", { exact: true }).first()).toBeVisible();

  const commentText = `Blocked pending DB index check ${Date.now()}`;
  await detailPanel.getByLabel("Task comment").fill(commentText);
  await page.route("**/api/v1/work/tasks/task_1/comments", route =>
    route.fulfill({ status: 503, json: { detail: "Could not save comment" } }), { times: 1 });
  await detailPanel.getByRole("button", { name: "Post comment" }).click();
  await expect(detailPanel.getByRole("alert")).toHaveText("Could not save comment");
  await expect(detailPanel.getByLabel("Task comment")).toHaveValue(commentText);
  await detailPanel.getByRole("button", { name: "Post comment" }).click();
  await expect(detailPanel.getByRole("status").filter({ hasText: /Comment posted/i })).toBeVisible();
  await expect(detailPanel.getByText(commentText)).toBeVisible();

  await page.reload();
  await expect(page).toHaveURL(/\/work\?task=task_1/);
  await expect(detailPanel.getByText("Blocked", { exact: true }).first()).toBeVisible();
  await expect(detailPanel.getByText(commentText)).toBeVisible();

  await detailPanel.getByRole("button", { name: "Close details" }).focus();
  await page.keyboard.press("Escape");
  await expect(detailPanel).toHaveCount(0);
  await expect(page).toHaveURL(/\/work$/);
  await expect(taskRow).toBeFocused();
});
