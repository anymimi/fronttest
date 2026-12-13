import { test as base, expect } from "@playwright/test";

/**
 * Extended Playwright test fixture that fails hard on any unexpected runtime error:
 * - uncaught pageerror
 * - console.error
 * - HTTP 5xx response
 * - failed network request
 */
export const test = base.extend({
  page: async ({ page }, use) => {
    const unexpectedErrors: string[] = [];

    const onPageError = (error: Error) => {
      unexpectedErrors.push(`[pageerror] ${error.message}`);
    };

    const onConsole = (msg: import("@playwright/test").ConsoleMessage) => {
      if (msg.type() === "error") {
        unexpectedErrors.push(`[console.error] ${msg.text()}`);
      }
    };

    const onResponse = (response: import("@playwright/test").Response) => {
      if (response.status() >= 500) {
        unexpectedErrors.push(
          `[http ${response.status()}] ${response.request().method()} ${response.url()}`,
        );
      }
    };

    const onRequestFailed = (request: import("@playwright/test").Request) => {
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
