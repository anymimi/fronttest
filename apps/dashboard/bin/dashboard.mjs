#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startDashboardServer } from "../src/server.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultRepoRoot = path.resolve(__dirname, "../../..");

const port = Number.parseInt(process.env.DASHBOARD_PORT ?? "4180", 10);
const projectDir = process.env.DASHBOARD_PROJECT_DIR
  ? path.resolve(process.env.DASHBOARD_PROJECT_DIR)
  : defaultRepoRoot;

if (Number.isNaN(port) || port < 0 || port > 65535) {
  console.error(`[dashboard] Invalid DASHBOARD_PORT: ${process.env.DASHBOARD_PORT}`);
  process.exit(1);
}

const { server, url } = await startDashboardServer({
  port,
  defaultProjectDir: projectDir,
});

console.log(`[dashboard] Front Test 測試與驗收中控台已啟動`);
console.log(`[dashboard] URL: ${url}`);
console.log(`[dashboard] Project: ${projectDir}`);

const shutdown = () => {
  server.close(() => {
    process.exit(0);
  });
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
