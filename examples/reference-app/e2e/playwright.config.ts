import path from "node:path";
import { defineConfig, devices, type ReporterDescription } from "@playwright/test";

const dirname = __dirname;
const repoRoot = path.resolve(dirname, "../../..");

const reporters: ReporterDescription[] = [
  ["list"],
  [
    "html",
    {
      outputFolder: path.join(repoRoot, "playwright-report"),
      open: "never",
    },
  ],
  [
    "json",
    {
      outputFile: path.join(repoRoot, "test-results/e2e-results.json"),
    },
  ],
];

if (process.env.CI) {
  reporters.push(["github"]);
}

export default defineConfig({
  testDir: path.join(dirname, "tests"),
  outputDir: path.join(repoRoot, "test-results"),
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: reporters,
  use: {
    baseURL: "http://127.0.0.1:4173",
    viewport: { width: 1280, height: 800 },
    video: "on",
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
    },
  ],
  webServer: {
    command: "pnpm --filter @front-test/web dev --host 127.0.0.1 --port 4173",
    url: "http://127.0.0.1:4173",
    cwd: repoRoot,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
