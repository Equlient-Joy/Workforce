import { expect, test, type Page } from "@playwright/test";

async function expectViewportFit(page: Page) {
  const excess = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(excess, `horizontal overflow on ${page.url()}`).toBeLessThanOrEqual(1);
}

const routes = [
  ["Work", "Work"],
  ["People", "People"],
  ["Requests", "Requests"],
  ["Payroll", "Payroll"],
  ["Reports", "Reports & Scenarios"],
  ["Settings", "Settings"],
] as const;

for (const width of [360, 820, 1440]) {
  test(`navigation, record details and keyboard focus at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Sign in to Workforce" })).toBeVisible();
    await expectViewportFit(page);
    await page.getByRole("button", { name: /Neha Kapoor/ }).click();
    await expect(page.getByRole("heading", { name: "Action queue" })).toBeVisible();
    await expectViewportFit(page);

    const phone = width < 768;
    const nav = page.getByRole("navigation", { name: phone ? "Mobile navigation" : "Primary" });
    const otherNav = page.getByRole("navigation", { name: phone ? "Primary" : "Mobile navigation" });
    await expect(nav).toBeVisible();
    await expect(otherNav).toBeHidden();
    if (!phone) {
      const label = nav.getByRole("link", { name: "Today" }).getByText("Today");
      if (width < 1200) await expect(label).toBeHidden();
      else await expect(label).toBeVisible();
    }

    for (const [name, heading] of routes) {
      if (phone && ["Payroll", "Reports", "Settings"].includes(name)) {
        await nav.getByRole("button", { name: "More" }).click();
        await page.getByRole("dialog", { name: "More" }).getByRole("link", { name, exact: true }).click();
      } else {
        await nav.getByRole("link", { name, exact: true }).click();
      }
      await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
      await expect(page.getByRole("main").getByText(/loading/i)).toHaveCount(0);
      await expectViewportFit(page);

      if (name === "People") {
        const row = page.getByRole("button", { name: /Aarav Sharma/ }).first();
        await row.focus();
        await page.keyboard.press("Enter");
        await expect(page).toHaveURL(/emp=emp_aarav/);
        const panel = page.getByRole(width >= 1200 ? "complementary" : "dialog", { name: /Aarav Sharma/ });
        await expect(panel).toBeVisible();
        await expectViewportFit(page);
        const close = panel.getByRole("button", { name: "Close details" });
        await expect(close).toBeFocused();
        expect(await close.evaluate(el => getComputedStyle(el).outlineStyle)).toBe("solid");
        if (width < 1200) {
          expect(await panel.evaluate(el => parseFloat(getComputedStyle(el).animationDuration))).toBeLessThan(0.001);
          await page.keyboard.press("Shift+Tab");
          expect(await panel.evaluate(el => el.contains(document.activeElement))).toBe(true);
        }
        await page.keyboard.press("Escape");
        await expect(panel).toHaveCount(0);
        await expect(row).toBeFocused();
        await row.click();
        await page.goBack();
        await expect(page).toHaveURL(/\/people$/);
        await expect(panel).toHaveCount(0);
      }
    }
    expect(errors).toEqual([]);
  });
}

test("directory shows loading, retry and empty states while preserving the search", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: /Aarav Sharma/ }).click();
  await expect(page).toHaveURL(/\/today$/);

  let releaseRequest!: () => void;
  const gate = new Promise<void>(resolve => { releaseRequest = resolve; });
  let unavailable = true;
  await page.route("**/api/v1/people/employees?q=*", async route => {
    await gate;
    if (unavailable) {
      await route.fulfill({ status: 503, json: { detail: "Directory temporarily unavailable" } });
    } else {
      await route.continue();
    }
  });
  await page.goto("/people");
  await expect(page.getByRole("status", { name: "" }).filter({ hasText: "Loading directory" })).toBeVisible();
  releaseRequest();
  await expect(page.getByRole("alert").filter({ hasText: "Directory temporarily unavailable" })).toBeVisible();
  unavailable = false;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByRole("button", { name: /Aarav Sharma/ }).first()).toBeVisible();
  await page.getByRole("searchbox", { name: "Search directory" }).fill("no-such-workforce-person");
  await expect(page.getByText("No matching employees")).toBeVisible();
  await expect(page.getByRole("searchbox")).toHaveValue("no-such-workforce-person");
});

test("editing a bonus scenario preserves its last submitted inputs and result", async ({ page }) => {
  await page.goto("/reports");
  await page.getByRole("button", { name: /Neha Kapoor/ }).click();
  await expect(page).toHaveURL(/\/reports$/);
  await expect(page.getByLabel("Bonus cycle")).toBeVisible();
  const budget = page.getByLabel("Budget INR");
  await budget.fill("15750");
  await page.getByRole("button", { name: "Simulate bonus pool" }).click();
  const submitted = page.locator("dd", { hasText: "₹15,750.00" });
  await expect(submitted).toBeVisible();
  await budget.fill("17500");
  await expect(page.getByText(/Draft changed/)).toBeVisible();
  await expect(submitted).toBeVisible();
  await page.getByRole("button", { name: "Simulate bonus pool" }).click();
  await expect(page.locator("dd", { hasText: "₹17,500.00" })).toBeVisible();
  await expect(page.getByText(/Draft changed/)).toHaveCount(0);
});
