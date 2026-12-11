import { expect, test, type Page } from "@playwright/test";

async function switchAccount(page: Page, currentName: string, nextName: string) {
  await page.getByRole("button", { name: new RegExp(`Account menu, ${currentName}`, "i") }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.getByRole("button", { name: new RegExp(nextName, "i") }).click();
  await expect(page).toHaveURL(/\/today/);
}

test("two-person payroll approval finalizes December run and employee views and prints own statement", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: /Devendra Joshi/i }).click();
  await expect(page).toHaveURL(/\/today/);
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Payroll" }).click();
  await expect(page.getByRole("heading", { name: /Pay Run 2026-12/i })).toBeVisible();

  // Preparer cannot finalize own run
  const disabledBtn = page.getByRole("button", { name: /Reviewer required to finalize/i });
  await expect(disabledBtn).toBeDisabled();
  await expect(page.getByText(/Two-person signoff enforced: another finance reviewer must finalize/i)).toBeVisible();

  // Resolve unpaid leave adjustment line and follow pending attendance correction link
  const resolveBtn = page.getByRole("button", { name: "Mark resolved" });
  await expect(resolveBtn).toBeVisible();
  await resolveBtn.click();
  await expect(page.getByRole("status").filter({ hasText: /Adjustment marked resolved/i })).toBeVisible();

  await page.getByRole("link", { name: /Open in Requests/i }).click();
  await expect(page).toHaveURL(/\/requests\?id=req_att_1/);

  // Manager approves pending attendance correction for 2026-12-08
  await switchAccount(page, "Devendra Joshi", "Priya Nair");
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Requests" }).click();
  const attBtn = page.getByRole("button", { name: /Missing clock-out on 2026-12-08/i }).first();
  await expect(attBtn).toBeVisible();
  await attBtn.click();
  const detailPanel = page.getByRole("complementary");
  await detailPanel.getByRole("button", { name: "Approve" }).click();
  await expect(detailPanel.getByRole("status").filter({ hasText: /Request approved/i })).toBeVisible();

  // Separate finance reviewer finalizes 2026-12
  await switchAccount(page, "Priya Nair", "Neha Kapoor");
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Payroll" }).click();
  await expect(page.getByRole("heading", { name: /Pay Run 2026-12/i })).toBeVisible();
  await expect(page.getByText(/All blockers are resolved\. You can finalize this pay run/i)).toBeVisible();

  const finalizeBtn = page.getByRole("button", { name: "Finalize pay run" });
  await expect(finalizeBtn).toBeEnabled();
  await finalizeBtn.click();
  await expect(page.getByRole("status").filter({ hasText: /Pay run finalized/i })).toBeVisible();
  await expect(page.getByText(/Reviewed and approved by Neha Kapoor/i)).toBeVisible();

  const csvResp = await page.request.get("/api/v1/payroll/runs/run_2026_12/export.csv");
  expect(csvResp.status()).toBe(200);
  const csvBody = await csvResp.text();
  expect(csvBody).toContain("Aarav Sharma");
  expect(csvBody).toContain("Neha Kapoor");

  // Employee opens and prints own newly finalized 2026-12 statement
  await switchAccount(page, "Neha Kapoor", "Aarav Sharma");
  await page.getByRole("button", { name: /Account menu, Aarav Sharma/i }).click();
  await page.getByRole("link", { name: /My salary statements/i }).click();
  await expect(page).toHaveURL(/\/payroll\?view=statements/);

  const decStatementRow = page.locator("li", { hasText: /2026-12 — Net ₹150000\.00/ });
  await expect(decStatementRow).toBeVisible();
  await decStatementRow.getByRole("button", { name: "Open statement" }).click();

  const statementPanel = page.getByRole("complementary");
  await expect(statementPanel.getByRole("heading", { name: /Salary Statement — 2026-12/i })).toBeVisible();
  await expect(statementPanel.getByText(/Approved by Neha Kapoor/i)).toBeVisible();
  await expect(statementPanel.getByText("₹150000.00").first()).toBeVisible();

  await page.evaluate(() => {
    (window as Window & { __printCalls?: number }).__printCalls = 0;
    window.print = () => {
      (window as Window & { __printCalls?: number }).__printCalls =
        ((window as Window & { __printCalls?: number }).__printCalls ?? 0) + 1;
    };
  });
  await statementPanel.getByRole("button", { name: "Print statement" }).click();
  await expect.poll(() => page.evaluate(() => (window as Window & { __printCalls?: number }).__printCalls)).toBe(1);

  for (const width of [360, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ media: "print" });
    const document = page.locator("article.payroll-printout");
    await expect(document.locator("h1")).toHaveText("Salary Statement — 2026-12");
    await expect(document.getByText("Aarav Sharma")).toBeVisible();
    await expect(document.getByText("₹150000.00").first()).toBeVisible();
    await expect(page.locator(".workspace-shell")).toBeHidden();
    await page.emulateMedia({ media: "screen" });
    await expect(document).toBeHidden();
  }

  // Chromium lays out A4 at about 794px while the desktop window stays 1440px wide.
  await page.emulateMedia({ media: "print" });
  const printout = page.locator("article.payroll-printout");
  const paperLayout = await printout.evaluateHandle(article => {
    const measurement = { coverage: 0 };
    matchMedia("(max-width: 900px)").addEventListener("change", event => {
      if (event.matches) {
        measurement.coverage = article.getBoundingClientRect().width / document.documentElement.clientWidth;
      }
    }, { once: true });
    return measurement;
  });
  await page.pdf({ format: "A4" });
  expect((await paperLayout.jsonValue()).coverage).toBeGreaterThan(0.9);
});
