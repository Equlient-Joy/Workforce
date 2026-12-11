import { expect, test } from "@playwright/test";

test("employee mobile check-in and leave -> manager keyboard approval with coverage impact", async ({ browser }) => {
  const empCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const empPage = await empCtx.newPage();
  await empPage.goto("/login");
  await empPage.getByRole("button", { name: /Aarav Sharma/i }).click();
  await expect(empPage).toHaveURL(/\/today/);

  // Inline attendance Fix & View balances stay on /today (do not open /people)
  await empPage.getByRole("button", { name: "View balances" }).click();
  await expect(empPage).toHaveURL(/\/today/);
  await expect(empPage.getByText(/2026 Leave Balances/i)).toBeVisible();
  const fixBtn = empPage.getByRole("button", { name: "Fix", exact: true });
  await expect(fixBtn).toBeVisible();
  await fixBtn.click();
  await expect(empPage).toHaveURL(/\/today/);
  await expect(empPage.getByRole("button", { name: "Submit correction" })).toBeVisible();
  await empPage.getByRole("button", { name: "Cancel" }).first().click();

  // Mobile check-in & leave submission
  const checkInBtn = empPage.getByRole("button", { name: "Check in" });
  if (await checkInBtn.isVisible()) {
    await checkInBtn.click();
    await expect(empPage.getByRole("button", { name: "Check out" })).toBeVisible();
  }
  await empPage.getByRole("button", { name: "Submit leave" }).click();
  await expect(empPage.getByText(/Leave request submitted/i)).toBeVisible();
  await empCtx.close();

  // Manager desktop flow with keyboard focus & reload persistence
  const mgrCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const mgrPage = await mgrCtx.newPage();
  await mgrPage.goto("/login");
  await mgrPage.getByRole("button", { name: /Priya Nair/i }).click();
  await expect(mgrPage).toHaveURL(/\/today/);

  await mgrPage.getByRole("link", { name: "Requests" }).first().click();
  await mgrPage.getByRole("button", { name: /Annual leave \(2026-12-18/i }).first().click();
  await expect(mgrPage.getByText(/Coverage gap warning/i)).toBeVisible();

  const approveBtn = mgrPage.getByRole("button", { name: "Approve" });
  await approveBtn.focus();
  await approveBtn.press("Enter");
  await expect(mgrPage.getByText("approved").first()).toBeVisible();

  await mgrPage.reload();
  await expect(mgrPage.getByText(/Annual leave \(2026-12-18/i).first()).toBeVisible();
  await mgrCtx.close();
});
