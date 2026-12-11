import { expect, test, type Page } from "@playwright/test";

async function switchAccount(page: Page, currentName: string, nextName: string) {
  await page.getByRole("button", { name: new RegExp(`Account menu, ${currentName}`, "i") }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.getByRole("button", { name: new RegExp(nextName, "i") }).click();
  await expect(page).toHaveURL(/\/today/);
}

test("office services ticket creation, assignment, comment, and resolution", async ({ page }) => {
  const uniqueTag = Date.now().toString(36);
  const ticketSubject = `Room B cable check ${uniqueTag}`;

  await page.goto("/login");
  await page.getByRole("button", { name: /Aarav Sharma/i }).click();
  await expect(page).toHaveURL(/\/today/);

  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Requests" }).click();
  await page.getByRole("button", { name: "Help desk", exact: true }).click();
  await page.getByRole("button", { name: "New ticket" }).click();

  const dialog = page.getByRole("dialog", { name: "New ticket" });
  await dialog.getByLabel("Ticket category").selectOption("facilities");
  await dialog.getByLabel("Subject").fill(ticketSubject);
  await dialog.getByLabel("Details").fill("Wall plate HDMI connector intermittent.");
  await dialog.getByRole("button", { name: "Submit ticket" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: new RegExp(ticketSubject) })).toBeVisible();

  await switchAccount(page, "Aarav Sharma", "Suresh Iyer");
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Requests" }).click();
  await page.getByRole("button", { name: "Help desk", exact: true }).click();
  await expect(page.getByText(/Conference room B projector flicker/i)).toBeVisible();

  await page.getByRole("button", { name: new RegExp(ticketSubject) }).click();
  const detailPanel = page.getByRole("complementary");
  await detailPanel.getByLabel("Ticket assignee").selectOption("emp_office");
  await detailPanel.getByLabel("Resolution note").fill("Replaced HDMI wall plate.");
  await detailPanel.getByRole("button", { name: "Resolve" }).click();
  await expect(detailPanel.getByRole("status").filter({ hasText: /Ticket updated/i })).toBeVisible();

  const commentText = `Verified projector signal ${uniqueTag}`;
  await detailPanel.getByLabel("Ticket comment").fill(commentText);
  await detailPanel.getByRole("button", { name: "Post comment" }).click();
  await expect(detailPanel.getByText(commentText)).toBeVisible();

  await page.reload();
  await expect(detailPanel.getByText("Resolved", { exact: true }).first()).toBeVisible();
  await expect(detailPanel.getByText(/Resolution: Replaced HDMI wall plate\./i)).toBeVisible();
  await expect(detailPanel.getByText(commentText)).toBeVisible();
});

test("expense receipt upload and download byte-for-byte comparison", async ({ page }) => {
  const uniqueTag = Date.now().toString(36);
  const category = `Client Travel ${uniqueTag}`;
  const receiptBytes = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from(`workforce-e2e-receipt-${uniqueTag}`, "utf8"),
  ]);

  await page.goto("/login");
  await page.getByRole("button", { name: /Aarav Sharma/i }).click();
  await expect(page).toHaveURL(/\/today/);

  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Requests" }).click();
  await page.getByRole("button", { name: "Expenses", exact: true }).click();
  await page.getByRole("button", { name: "New claim" }).click();

  const dialog = page.getByRole("dialog", { name: "New claim" });
  await dialog.getByLabel("Amount INR").fill("1425.75");
  await dialog.getByLabel("Expense category").fill(category);
  await dialog.getByLabel("Expense date").fill("2026-12-10");
  await dialog.getByLabel("Receipt upload").setInputFiles({
    name: `receipt-${uniqueTag}.png`,
    mimeType: "image/png",
    buffer: receiptBytes,
  });
  await expect(dialog.getByRole("status").filter({ hasText: /Receipt uploaded/i })).toBeVisible();
  await dialog.getByRole("button", { name: "Submit claim" }).click();
  await expect(dialog).toHaveCount(0);

  const expenseRow = page.getByRole("button", { name: new RegExp(`₹1425\\.75 · ${category}`) });
  await expect(expenseRow).toBeVisible();
  await expenseRow.click();

  const detailPanel = page.getByRole("complementary");
  const downloadLink = detailPanel.getByRole("link", { name: /Download receipt/i });
  await expect(downloadLink).toBeVisible();
  const receiptHref = await downloadLink.getAttribute("href");
  expect(receiptHref).toMatch(/^\/api\/v1\/attachments\//);

  const empDownload = await page.request.get(receiptHref!);
  expect(empDownload.status()).toBe(200);
  expect(empDownload.headers()["content-type"]).toContain("image/png");
  const empBytes = Buffer.from(await empDownload.body());
  expect(empBytes.equals(receiptBytes)).toBe(true);

  // Finance reviewer can also download identical receipt bytes
  await switchAccount(page, "Aarav Sharma", "Neha Kapoor");
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Requests" }).click();
  await page.getByRole("button", { name: "Expenses", exact: true }).click();
  await page.getByRole("button", { name: new RegExp(`₹1425\\.75 · ${category}`) }).click();

  const finHref = await detailPanel.getByRole("link", { name: /Download receipt/i }).getAttribute("href");
  expect(finHref).toBe(receiptHref);
  const finDownload = await page.request.get(finHref!);
  expect(finDownload.status()).toBe(200);
  expect(Buffer.from(await finDownload.body()).equals(receiptBytes)).toBe(true);
});

test("reports chart and table totals match", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: /Suresh Iyer/i }).click();
  await expect(page).toHaveURL(/\/today/);

  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Reports" }).click();
  await expect(page).toHaveURL(/\/reports/);

  const table = page.getByRole("table");
  const bodyRows = table.locator("tbody tr");
  await expect(bodyRows.first()).toBeVisible();
  await expect(table.locator("caption")).toContainText("data table");
  await expect(page.locator("svg.recharts-surface").first()).toBeVisible();

  const rowCount = await bodyRows.count();
  expect(rowCount).toBeGreaterThan(0);

  let sumAvailable = 0;
  let sumGap = 0;
  for (let i = 0; i < rowCount; i++) {
    const row = bodyRows.nth(i);
    sumAvailable += Number((await row.locator("td").nth(3).locator("> span").last().innerText()).trim());
    sumGap += Number((await row.locator("td").nth(5).locator("> span").last().innerText()).trim());
  }

  const footerRow = table.locator("tfoot tr");
  await expect(footerRow.locator("td").nth(0).locator("> span").last()).toHaveText(`Total (${rowCount} days)`);
  await expect(footerRow.locator("td").nth(3).locator("> span").last()).toHaveText(String(sumAvailable));
  await expect(footerRow.locator("td").nth(5).locator("> span").last()).toHaveText(String(sumGap));

  await expect(page.getByText(`Available: ${sumAvailable} · Gap: ${sumGap}`, { exact: true })).toBeVisible();
  await expect(page.getByText(`Available total: ${sumAvailable}`, { exact: true })).toBeVisible();
  await expect(page.getByText(`Total gap: ${sumGap}`, { exact: true })).toBeVisible();

  // Verify count consistency on Work at Risk tab as well
  await page.getByRole("button", { name: "Work at Risk", exact: true }).click();
  await expect(table.locator("caption")).toContainText(/risk/i);
  await expect(bodyRows.first()).toBeVisible();
  const riskCount = await bodyRows.count();
  expect(riskCount).toBeGreaterThan(0);
  await expect(footerRow.locator("td").nth(0).locator("> span").last()).toHaveText(`Total (${riskCount} at risk)`);
  await expect(page.getByText(`Total tasks at risk: ${riskCount}`, { exact: true })).toBeVisible();
  await expect(page.getByText(`At-risk tasks: ${riskCount}`, { exact: true })).toBeVisible();
});
