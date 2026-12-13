import {
  test as base,
  expect,
  type ConsoleMessage,
  type Request,
  type Response,
} from "@playwright/test";

/**
 * 通用 Playwright 測試 Fixture：對任何非預期執行期錯誤一律硬失敗（Hard Fail）。
 * Universal Playwright test fixture that fails hard on unexpected runtime errors:
 * - uncaught `pageerror`
 * - `console.error`
 * - HTTP >= 500 server responses
 * - `requestfailed` network failures
 *
 * 使用方式 / Usage:
 *   import { test, expect } from "./fixtures";
 *
 * ---------------------------------------------------------------------------
 * 無障礙（Accessibility / A11y）輔助說明（可選，需安裝 `@axe-core/playwright`）
 * Optional Accessibility check with `@axe-core/playwright`:
 *
 *   pnpm add -D @axe-core/playwright
 *
 *   import AxeBuilder from "@axe-core/playwright";
 *
 *   test("首頁無嚴重無障礙違規", async ({ page }) => {
 *     await page.goto("/");
 *     const results = await new AxeBuilder({ page })
 *       .withTags(["wcag2a", "wcag2aa"])
 *       .analyze();
 *     const severe = results.violations.filter(
 *       (v) => v.impact === "critical" || v.impact === "serious",
 *     );
 *     expect(severe, JSON.stringify(severe, null, 2)).toEqual([]);
 *   });
 * ---------------------------------------------------------------------------
 */
export const test = base.extend({
  page: async ({ page }, use) => {
    const unexpectedErrors: string[] = [];

    const onPageError = (error: Error) => {
      unexpectedErrors.push(`[pageerror] ${error.message}`);
    };

    const onConsole = (msg: ConsoleMessage) => {
      if (msg.type() === "error") {
        unexpectedErrors.push(`[console.error] ${msg.text()}`);
      }
    };

    const onResponse = (response: Response) => {
      if (response.status() >= 500) {
        unexpectedErrors.push(
          `[http ${response.status()}] ${response.request().method()} ${response.url()}`,
        );
      }
    };

    const onRequestFailed = (request: Request) => {
      const reason = request.failure()?.errorText ?? "unknown failure";
      unexpectedErrors.push(
        `[requestfailed] ${request.method()} ${request.url()} (${reason})`,
      );
    };

    page.on("pageerror", onPageError);
    page.on("console", onConsole);
    page.on("response", onResponse);
    page.on("requestfailed", onRequestFailed);

    await use(page);

    page.off("pageerror", onPageError);
    page.off("console", onConsole);
    page.off("response", onResponse);
    page.off("requestfailed", onRequestFailed);

    expect(
      unexpectedErrors,
      `Unexpected browser/network errors detected:\n${unexpectedErrors.join("\n")}`,
    ).toEqual([]);
  },
});

export { expect };
