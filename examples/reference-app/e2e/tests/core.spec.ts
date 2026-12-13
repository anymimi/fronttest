import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";

async function expectNoA11yViolations(
  page: import("@playwright/test").Page,
  pageLabel: string,
): Promise<void> {
  const results = await new AxeBuilder({ page }).analyze();
  expect(
    results.violations,
    `Accessibility violations on ${pageLabel}:\n${results.violations
      .map((v) => `- [${v.impact ?? "unknown"}] ${v.id}: ${v.help}`)
      .join("\n")}`,
  ).toEqual([]);
}

async function loginToWorkspace(
  page: import("@playwright/test").Page,
  options?: { auditA11y?: boolean },
): Promise<void> {
  await page.goto("/");
  await expect(page.getByTestId("login-form")).toBeVisible();
  if (options?.auditA11y) {
    await expectNoA11yViolations(page, "Login Page");
  }
  await page.getByTestId("login-email-input").fill("owner@front-test.dev");
  await page.getByTestId("login-password-input").fill("demo-pass");
  await page.getByTestId("login-submit-button").click();
  await expect(page).toHaveURL(/\/workspace\?tenant=tenant-alpha/);
  await expect(page.getByTestId("workspace-project-list")).toBeVisible();
  if (options?.auditA11y) {
    await expectNoA11yViolations(page, "Workspace Page");
  }
}

test.describe("Cloud Core E2E", () => {
  test("1. Login -> Workspace -> Create and open prototype document", async ({
    page,
  }) => {
    await loginToWorkspace(page, { auditA11y: true });

    // Existing Tenant Alpha projects should be visible
    await expect(page.getByTestId("project-card-alpha-checkout")).toBeVisible();

    // Create a new prototype document
    await page
      .getByTestId("create-project-title-input")
      .fill("Launch Flow Spec");
    await page.getByTestId("create-project-submit").click();

    // Should navigate into editor with the new document loaded
    await expect(page).toHaveURL(/\/editor\/tenant-alpha-launch-flow-spec-/);
    await expect(page.getByTestId("editor-page")).toBeVisible();
    await expect(page.getByTestId("editor-doc-title")).toHaveText(
      "Launch Flow Spec",
    );
    await expect(page.getByTestId("prototype-editor")).toBeVisible();
    await expectNoA11yViolations(page, "Editor Page");

    // Navigate back and open an existing project
    await page.getByTestId("editor-back-button").click();
    await expect(page).toHaveURL(/\/workspace\?tenant=tenant-alpha/);
    await page.getByTestId("open-project-alpha-checkout").click();
    await expect(page).toHaveURL(/\/editor\/alpha-checkout\?tenant=tenant-alpha/);
    await expect(page.getByTestId("editor-doc-title")).toHaveText(
      "Alpha Checkout Flow",
    );
  });

  test("2. Switching tenant clears frontend store and cache with zero residual data", async ({
    page,
  }) => {
    await loginToWorkspace(page);

    // Open a Tenant Alpha document so both workspace list and editor cache are populated
    await expect(page.getByTestId("project-card-alpha-checkout")).toBeVisible();
    await page.getByTestId("open-project-alpha-checkout").click();
    await expect(page.getByTestId("editor-doc-title")).toHaveText(
      "Alpha Checkout Flow",
    );

    // Install a MutationObserver before switching to assert Tenant A cards/titles never linger
    await page.evaluate(() => {
      const w = window as unknown as {
        __leakedAlphaAfterSwitch?: boolean;
      };
      w.__leakedAlphaAfterSwitch = false;
      const observer = new MutationObserver(() => {
        const shell = document.querySelector("[data-testid='app-shell']");
        if (shell?.getAttribute("data-active-tenant") === "tenant-beta") {
          const alphaCard = document.querySelector(
            "[data-tenant-id='tenant-alpha']",
          );
          if (alphaCard) {
            w.__leakedAlphaAfterSwitch = true;
          }
        }
      });
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
      });
    });

    // Switch to Tenant Beta
    await page.getByTestId("tenant-switcher").selectOption("tenant-beta");

    // Immediately verify URL switched and Tenant Alpha editor/cards are gone
    await expect(page).toHaveURL(/\/workspace\?tenant=tenant-beta/);
    await expect(page.getByTestId("editor-page")).toHaveCount(0);
    await expect(page.getByTestId("project-card-alpha-checkout")).toHaveCount(
      0,
    );

    // Wait for Tenant Beta projects to finish loading
    await expect(page.getByTestId("project-card-beta-onboarding")).toBeVisible();
    await expect(
      page.locator("[data-tenant-id='tenant-alpha']"),
    ).toHaveCount(0);

    const leaked = await page.evaluate(() => {
      return (
        (window as unknown as { __leakedAlphaAfterSwitch?: boolean })
          .__leakedAlphaAfterSwitch ?? false
      );
    });
    expect(leaked).toBe(false);
  });

  test("3. Editor interaction and dual-viewport screenshots (1280x800 & 390x844) with video", async ({
    page,
  }, testInfo) => {
    await loginToWorkspace(page);
    await page.getByTestId("open-project-alpha-checkout").click();
    await expect(page.getByTestId("prototype-editor")).toBeVisible();

    // Edit text node and verify undo/redo
    const textInput = page.getByTestId("editor-node-input-alpha-heading");
    await textInput.fill("Alpha Checkout v2");
    await expect(textInput).toHaveValue("Alpha Checkout v2");
    await page.getByTestId("editor-undo").click();
    await expect(textInput).toHaveValue("Alpha Checkout Summary");
    await page.getByTestId("editor-redo").click();
    await expect(textInput).toHaveValue("Alpha Checkout v2");

    // Drag box node on canvas
    const cardNode = page.getByTestId("editor-node-alpha-card");
    const box = await cardNode.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(
        box.x + box.width / 2 + 60,
        box.y + box.height / 2 + 40,
      );
      await page.mouse.up();
    }
    await expect(cardNode).toHaveAttribute("data-x", "100");
    await expect(cardNode).toHaveAttribute("data-y", "152");

    // Desktop viewport (1280x800) screenshot attachment
    await page.setViewportSize({ width: 1280, height: 800 });
    const desktopShot = await page.screenshot({ fullPage: true });
    await testInfo.attach("desktop-1280x800", {
      body: desktopShot,
      contentType: "image/png",
    });

    // Mobile viewport (390x844) screenshot attachment
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId("prototype-editor")).toBeVisible();
    const mobileShot = await page.screenshot({ fullPage: true });
    await testInfo.attach("mobile-390x844", {
      body: mobileShot,
      contentType: "image/png",
    });
  });
});
