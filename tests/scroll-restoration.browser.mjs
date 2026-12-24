// Run against a local test catalogue with at least 30 in-stock products. Playwright can be
// supplied through PLAYWRIGHT_MODULE and CHROMIUM_EXECUTABLE without installing it here.
import assert from "node:assert/strict";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE });
const baseUrl = process.env.BASE_URL || "http://localhost:3000";

try {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport });
    await context.route("**/*", (route) => {
      const hostname = new URL(route.request().url()).hostname;
      return hostname === "localhost" || hostname === "127.0.0.1" ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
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
    for (const product of await products.all()) {
      assert.equal(await product.getByText(/^(Out of Stock|Ready to Ship|Preorder)$/).count(), 1);
    }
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
    await page.waitForFunction(() =>
      document.querySelectorAll('a[href^="/products/"]').length === 25 &&
      !document.body.textContent.includes("Out of Stock")
    );
    assert.equal(await page.getByText("Out of Stock", { exact: true }).count(), 0);
    await products.nth(24).scrollIntoViewIfNeeded();
    await page.waitForFunction(() => document.querySelectorAll('a[href^="/products/"]').length >= 30);
    await products.nth(28).scrollIntoViewIfNeeded();
    const inStockPosition = await page.evaluate(() => ({
      y: scrollY,
      count: document.querySelectorAll('a[href^="/products/"]').length,
    }));
    const inStockHref = await products.nth(28).getAttribute("href");
    await products.nth(28).click();
    await page.waitForURL(`${baseUrl}${inStockHref}`);
    await page.locator("h1").waitFor();
    await page.goBack();
    await page.waitForURL(`${baseUrl}/search`);
    await page.waitForFunction(() => document.querySelector('#in-stock-only')?.getAttribute('aria-checked') === 'true');
    await page.waitForFunction(({ y, count }) =>
      document.querySelectorAll('a[href^="/products/"]').length === count && Math.abs(scrollY - y) <= 1,
    inStockPosition).catch(async (error) => {
      console.error({ expected: inStockPosition, actual: await page.evaluate(() => ({ y: scrollY, count: document.querySelectorAll('a[href^="/products/"]').length, history: history.state.productList })) });
      throw error;
    });
    await page.getByRole("combobox").filter({ hasText: "Price (low to high)" }).waitFor();
    assert.equal(await page.getByText("Out of Stock", { exact: true }).count(), 0);
    console.log(`${viewport.width}px: restored stock filter and item 29 at ${inStockPosition.y}px`);
    assert.deepEqual(errors, []);
    await context.close();
  }
} finally {
  await browser.close();
}
