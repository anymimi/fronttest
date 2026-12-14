#!/usr/bin/env node
import path from "node:path";
import { startDashboardServer } from "../src/server.ts";

const port = Number.parseInt(process.env.DASHBOARD_PORT ?? "4180", 10);
// Optional base directory for resolving relative project paths typed in the UI.
// It is never scanned automatically and nothing is ever written into it.
const baseDir = process.env.DASHBOARD_PROJECT_DIR
  ? path.resolve(process.env.DASHBOARD_PROJECT_DIR)
  : process.cwd();

if (Number.isNaN(port) || port < 0 || port > 65535) {
  console.error(`[front-test] Invalid DASHBOARD_PORT: ${process.env.DASHBOARD_PORT}`);
  process.exit(1);
}

const { server, url } = await startDashboardServer({ port, baseDir });

console.log(`[front-test] Dashboard: ${url}`);

const shutdown = () => {
  server.close(() => process.exit(0));
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
