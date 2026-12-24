// Run against a local test catalogue with at least 30 products. Playwright can be
// supplied through PLAYWRIGHT_MODULE and CHROMIUM_EXECUTABLE without installing it here.
import assert from "node:assert/strict";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE });
const baseUrl = process.env.BASE_URL || "http://localhost:3000";

try {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route(`${baseUrl}/search**`, async (route) => {
      if (route.request().method() === "POST") {
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
      await route.continue();
    });
    await page.goto(`${baseUrl}/search`);
    const products = page.locator('a[href^="/products/"]');
    await products.nth(24).waitFor();
    await products.nth(24).scrollIntoViewIfNeeded();
    await page.waitForFunction(() => document.querySelectorAll('a[href^="/products/"]').length >= 30);

    for (const index of [28, 26]) {
      const product = products.nth(index);
      await product.scrollIntoViewIfNeeded();
      const before = await page.evaluate(() => ({
        y: scrollY,
        count: document.querySelectorAll('a[href^="/products/"]').length,
      }));
      const href = await product.getAttribute("href");
      await product.click();
      await page.waitForURL(`${baseUrl}${href}`);
      await page.locator("h1").waitFor();
      await page.goBack();
      await page.waitForURL(`${baseUrl}/search`);
      await page.waitForFunction(({ y, count }) =>
        document.querySelectorAll('a[href^="/products/"]').length === count && Math.abs(scrollY - y) <= 1,
      before);
      console.log(`${viewport.width}px: restored item ${index + 1} at ${before.y}px`);
    }

    await page.evaluate(() => scrollTo(0, 0));
    await page.getByRole("combobox").click();
    await page.getByRole("option", { name: "Price (low to high)" }).click();
    await page.waitForFunction(() => document.querySelectorAll('a[href^="/products/"]').length === 25);
    const firstHref = await products.first().getAttribute("href");
    await products.first().click();
    await page.waitForURL(`${baseUrl}${firstHref}`);
    await page.locator("h1").waitFor();
    await page.goBack();
    await page.waitForURL(`${baseUrl}/search`);
    await page.getByRole("combobox").filter({ hasText: "Price (low to high)" }).waitFor();
    await page.waitForFunction(() => document.querySelectorAll('a[href^="/products/"]').length === 25);

    await page.getByRole("switch", { name: "In Stock Only" }).click();
    assert.equal(await page.getByText("Out of Stock", { exact: true }).count(), 0);
    const inStockHref = await products.first().getAttribute("href");
    await products.first().click();
    await page.waitForURL(`${baseUrl}${inStockHref}`);
    await page.locator("h1").waitFor();
    await page.goBack();
    await page.waitForURL(`${baseUrl}/search`);
    await page.waitForFunction(() => document.querySelector('#in-stock-only')?.getAttribute('aria-checked') === 'true');
    assert.equal(await page.getByText("Out of Stock", { exact: true }).count(), 0);
    assert.deepEqual(errors, []);
    await context.close();
  }
} finally {
  await browser.close();
}
