import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { z } from "zod";
import {
  ALLOWED_SCRIPTS,
  type AcceptanceDoc,
  type AllowedScript,
  type ChecklistItem,
  type CoverageMetric,
  type CoveragePackageSummary,
  type E2ESpecItem,
  type E2ESummary,
  type GitStatusInfo,
  type IntegrityStatus,
  type MediaArtifact,
  type OverviewResponse,
  type PlanProjectResponse,
  type RunEvent,
  type RunStartResponse,
  type SignoffResponse,
  type UrlAuditPageResult,
  type UrlAuditResponse,
  type UrlAuditScreenshot,
} from "./types.js";

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_REPO_ROOT = path.resolve(CURRENT_DIR, "../../..");
export const DEFAULT_STATIC_DIR = path.resolve(CURRENT_DIR, "../dist");

const ALLOWED_SCRIPT_SET = new Set<string>(ALLOWED_SCRIPTS);

const COVERAGE_THRESHOLD_PCT = 70;
const MAX_BODY_BYTES = 1024 * 1024;
const RUN_RETENTION_MS = 10 * 60 * 1000;

export const DEFAULT_CHECKLIST: readonly ChecklistItem[] = [
  {
    id: "integrity",
    label: "防作弊守門（check-test-integrity --all）通過，無測試弱化",
    checked: false,
  },
  {
    id: "unit-coverage",
    label: "單元測試全數通過且核心套件 V8 覆蓋率達標（>= 70%）",
    checked: false,
  },
  {
    id: "db-rls",
    label: "PostgreSQL RLS 多租戶隔離測試通過（非 superuser + fail-closed）",
    checked: false,
  },
  {
    id: "storybook-a11y",
    label: "Storybook UI 元件互動測試與無障礙（A11y）檢查通過",
    checked: false,
  },
  {
    id: "e2e-media",
    label: "Playwright E2E 核心流程通過，已檢視桌機（1280×800）／手機（390×844）截圖與錄影",
    checked: false,
  },
  {
    id: "openapi-contract",
    label: "OpenAPI 3.1 契約與後端路由同步，無契約漂移",
    checked: false,
  },
  {
    id: "security-secrets",
    label: "已確認無硬編碼正式環境金鑰、XSS 消毒規則與安全邊界未放寬",
    checked: false,
  },
  {
    id: "acceptance-docs",
    label: "批次驗收條件（AC）皆已核對完成，無核心項目殘留未驗證",
    checked: false,
  },
] as const;

const runRequestSchema = z.object({
  script: z.string().trim().min(1),
  projectDir: z.string().trim().min(1).optional(),
});

const signoffRequestSchema = z.object({
  batchId: z.string().trim().min(1).max(120),
  reviewer: z.string().trim().min(1).max(120),
  checklist: z
    .array(
      z.object({
        id: z.string().trim().min(1),
        label: z.string().trim().min(1),
        checked: z.boolean(),
      }),
    )
    .min(1),
  notes: z.string().max(10000).default(""),
  projectDir: z.string().trim().min(1).optional(),
});

const planRequestSchema = z.object({
  projectDir: z.string().trim().min(1).optional(),
});

const auditUrlRequestSchema = z.object({
  url: z.string().trim().min(1),
  maxPages: z.coerce.number().int().min(1).max(20).optional(),
  projectDir: z.string().trim().min(1).optional(),
});

interface RawPlannerResult {
  projectName: string;
  projectDir: string;
  outDir: string;
  framework: string;
  packageManager: string;
  routes: string[];
  interactiveElements: {
    forms: number;
    buttons: number;
    testIds: string[];
    ariaLabels: string[];
  };
  apiEndpoints: string[];
  planMarkdown: string;
  generatedSpec: string;
  files: {
    planPath: string | null;
    specPath: string | null;
  };
}

interface RawUrlAuditPage {
  url: string;
  status: number | null;
  ok: boolean;
  pageErrors: string[];
  consoleErrors: string[];
  serverErrors: string[];
  requestFailed: string[];
  brokenImages: string[];
  overflow: {
    desktop: { scrollWidth: number; clientWidth: number; hasOverflow: boolean };
    mobile: { scrollWidth: number; clientWidth: number; hasOverflow: boolean };
  };
  a11yViolations: Array<{
    id: string;
    impact: string;
    description: string;
    nodesCount: number;
  }>;
}

interface RawUrlAuditResult {
  ok: boolean;
  url: string;
  durationMs: number;
  summary: {
    totalPages: number;
    passedPages: number;
    failedPages: number;
    totalPageErrors: number;
    totalConsoleErrors: number;
    totalServerErrors: number;
    totalRequestFailed: number;
    totalBrokenImages: number;
    totalA11yViolations: number;
    a11yEnabled?: boolean;
  };
  pages: RawUrlAuditPage[];
  screenshots: {
    desktop: string | null;
    mobile: string | null;
  };
  reportPath: string | null;
}

interface RunSession {
  runId: string;
  script: AllowedScript;
  projectDir: string;
  startedAt: string;
  events: RunEvent[];
  listeners: Set<(event: RunEvent) => void>;
  done: boolean;
}

export interface DashboardServerOptions {
  defaultProjectDir?: string;
  staticDir?: string;
}

function sendJson(
  res: ServerResponse,
  statusCode: number,
  payload: unknown,
): void {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  res.end(body);
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > MAX_BODY_BYTES) {
      throw new Error("PAYLOAD_TOO_LARGE");
    }
    chunks.push(buf);
  }

  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) {
    return {};
  }
  return JSON.parse(raw) as unknown;
}

function isPathInsideDir(targetPath: string, allowedRoot: string): boolean {
  const relative = path.relative(allowedRoot, targetPath);
  return (
    relative !== "" &&
    !relative.startsWith("..") &&
    !path.isAbsolute(relative)
  );
}

function resolveValidatedProjectDir(
  rawProjectDir: string | null | undefined,
  defaultProjectDir: string,
): { ok: true; dir: string } | { ok: false; error: string } {
  const candidate =
    rawProjectDir && rawProjectDir.trim().length > 0
      ? rawProjectDir.trim()
      : defaultProjectDir;
  const resolved = path.resolve(candidate);

  try {
    const stat = fs.statSync(resolved);
    if (!stat.isDirectory()) {
      return {
        ok: false,
        error: `projectDir is not a directory: ${resolved}`,
      };
    }
  } catch {
    return {
      ok: false,
      error: `projectDir does not exist: ${resolved}`,
    };
  }

  const pkgJsonPath = path.join(resolved, "package.json");
  if (!fs.existsSync(pkgJsonPath)) {
    return {
      ok: false,
      error: `projectDir must contain package.json: ${resolved}`,
    };
  }

  return { ok: true, dir: resolved };
}

function resolveExistingDirectory(
  rawProjectDir: string | null | undefined,
  defaultProjectDir: string,
): { ok: true; dir: string } | { ok: false; error: string } {
  const candidate =
    rawProjectDir && rawProjectDir.trim().length > 0
      ? rawProjectDir.trim()
      : defaultProjectDir;
  const resolved = path.resolve(candidate);

  try {
    const stat = fs.statSync(resolved);
    if (!stat.isDirectory()) {
      return {
        ok: false,
        error: `projectDir is not a directory: ${resolved}`,
      };
    }
  } catch {
    return {
      ok: false,
      error: `projectDir does not exist: ${resolved}`,
    };
  }

  return { ok: true, dir: resolved };
}

function validateHttpUrl(
  rawUrl: string,
): { ok: true; url: string } | { ok: false; error: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: `Invalid URL: ${rawUrl}` };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      ok: false,
      error: `Unsupported URL protocol "${parsed.protocol}". Only http:// and https:// are allowed.`,
    };
  }
  return { ok: true, url: parsed.toString() };
}

function readProjectName(projectDir: string): string {
  try {
    const raw = fs.readFileSync(path.join(projectDir, "package.json"), "utf8");
    const parsed = JSON.parse(raw) as { name?: unknown };
    if (typeof parsed.name === "string" && parsed.name.trim().length > 0) {
      return parsed.name.trim();
    }
  } catch {
    // Fallback to directory basename
  }
  return path.basename(projectDir);
}

function collectGitStatus(projectDir: string): GitStatusInfo {
  try {
    const execOpts = {
      cwd: projectDir,
      encoding: "utf8" as const,
      stdio: ["ignore", "pipe", "pipe"] as ["ignore", "pipe", "pipe"],
      timeout: 5000,
    };
    const branch = execFileSync(
      "git",
      ["rev-parse", "--abbrev-ref", "HEAD"],
      execOpts,
    ).trim();
    const commit = execFileSync("git", ["rev-parse", "HEAD"], execOpts).trim();
    const commitShort = execFileSync(
      "git",
      ["rev-parse", "--short", "HEAD"],
      execOpts,
    ).trim();
    const porcelain = execFileSync(
      "git",
      ["status", "--porcelain"],
      execOpts,
    );
    const changedFiles = porcelain
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    return {
      isRepo: true,
      branch,
      commit,
      commitShort,
      clean: changedFiles.length === 0,
      changedFilesCount: changedFiles.length,
    };
  } catch {
    return {
      isRepo: false,
      branch: "unknown",
      commit: "",
      commitShort: "",
      clean: true,
      changedFilesCount: 0,
    };
  }
}

const ANSI_ESCAPE_REGEX = new RegExp(`${String.fromCharCode(0x1b)}\\[[0-9;]*m`, "g");

function stripAnsi(input: string): string {
  return input.replace(ANSI_ESCAPE_REGEX, "");
}

function collectIntegrityStatus(projectDir: string): IntegrityStatus {
  const checkedAt = new Date().toISOString();
  const scriptPath = path.join(
    projectDir,
    "scripts",
    "check-test-integrity.mjs",
  );
  if (!fs.existsSync(scriptPath)) {
    return {
      available: false,
      passed: false,
      summary: "專案未配置 scripts/check-test-integrity.mjs",
      checkedAt,
    };
  }

  try {
    const stdout = stripAnsi(
      execFileSync(process.execPath, [scriptPath, "--all"], {
        cwd: projectDir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 15000,
      }),
    ).trim();
    return {
      available: true,
      passed: true,
      summary: stdout || "PASS",
      checkedAt,
    };
  } catch (err: unknown) {
    const execErr = err as {
      stdout?: string | Buffer;
      stderr?: string | Buffer;
      message?: string;
    };
    const stderrText =
      typeof execErr.stderr === "string"
        ? execErr.stderr
        : execErr.stderr?.toString("utf8") ?? "";
    const stdoutText =
      typeof execErr.stdout === "string"
        ? execErr.stdout
        : execErr.stdout?.toString("utf8") ?? "";
    const combined = stripAnsi(
      stderrText || stdoutText || execErr.message || "FAILED",
    ).trim();
    return {
      available: true,
      passed: false,
      summary: combined,
      checkedAt,
    };
  }
}

interface PlaywrightAttachment {
  name?: string;
  contentType?: string;
  path?: string;
  body?: string;
}

interface PlaywrightResult {
  status?: string;
  duration?: number;
  attachments?: PlaywrightAttachment[];
}

interface PlaywrightTest {
  status?: string;
  results?: PlaywrightResult[];
}

interface PlaywrightSpec {
  title?: string;
  ok?: boolean;
  file?: string;
  tests?: PlaywrightTest[];
}

interface PlaywrightSuite {
  title?: string;
  file?: string;
  specs?: PlaywrightSpec[];
  suites?: PlaywrightSuite[];
}

interface PlaywrightReportJson {
  stats?: {
    startTime?: string;
    duration?: number;
    expected?: number;
    unexpected?: number;
    skipped?: number;
    flaky?: number;
  };
  suites?: PlaywrightSuite[];
}

function collectE2EResults(projectDir: string): {
  summary: E2ESummary;
  attachmentNameBySha1: Map<string, string>;
} {
  const reportPath = path.join(projectDir, "test-results", "e2e-results.json");
  const attachmentNameBySha1 = new Map<string, string>();

  if (!fs.existsSync(reportPath)) {
    return {
      summary: {
        available: false,
        total: 0,
        passed: 0,
        failed: 0,
        skipped: 0,
        flaky: 0,
        durationMs: 0,
        startTime: null,
        specs: [],
      },
      attachmentNameBySha1,
    };
  }

  try {
    const raw = fs.readFileSync(reportPath, "utf8");
    const data = JSON.parse(raw) as PlaywrightReportJson;
    const specs: E2ESpecItem[] = [];

    const walkSuite = (
      suite: PlaywrightSuite,
      parentSuiteTitle: string,
      parentFile: string,
    ): void => {
      const currentSuite = suite.title || parentSuiteTitle;
      const currentFile = suite.file || parentFile;

      for (const spec of suite.specs ?? []) {
        let durationMs = 0;
        let status: E2ESpecItem["status"] = spec.ok ? "passed" : "failed";

        for (const testItem of spec.tests ?? []) {
          if (testItem.status === "flaky") {
            status = "flaky";
          } else if (testItem.status === "skipped") {
            status = "skipped";
          } else if (testItem.status === "unexpected") {
            status = "failed";
          }

          for (const result of testItem.results ?? []) {
            if (typeof result.duration === "number") {
              durationMs += result.duration;
            }
            for (const att of result.attachments ?? []) {
              if (
                att.contentType === "image/png" &&
                typeof att.body === "string" &&
                typeof att.name === "string"
              ) {
                const hash = crypto
                  .createHash("sha1")
                  .update(Buffer.from(att.body, "base64"))
                  .digest("hex");
                attachmentNameBySha1.set(hash, att.name);
              }
            }
          }
        }

        specs.push({
          title: spec.title ?? "Unnamed spec",
          suite: currentSuite,
          file: spec.file ?? currentFile,
          ok: Boolean(spec.ok),
          status,
          durationMs: Math.round(durationMs),
        });
      }

      for (const child of suite.suites ?? []) {
        walkSuite(child, currentSuite, currentFile);
      }
    };

    for (const suite of data.suites ?? []) {
      walkSuite(suite, "", "");
    }

    const passed =
      data.stats?.expected ?? specs.filter((s) => s.status === "passed").length;
    const failed =
      data.stats?.unexpected ??
      specs.filter((s) => s.status === "failed").length;
    const skipped =
      data.stats?.skipped ?? specs.filter((s) => s.status === "skipped").length;
    const flaky =
      data.stats?.flaky ?? specs.filter((s) => s.status === "flaky").length;
    const total = passed + failed + skipped + flaky;
    const durationMs = Math.round(
      data.stats?.duration ?? specs.reduce((acc, s) => acc + s.durationMs, 0),
    );

    return {
      summary: {
        available: true,
        total,
        passed,
        failed,
        skipped,
        flaky,
        durationMs,
        startTime: data.stats?.startTime ?? null,
        specs,
      },
      attachmentNameBySha1,
    };
  } catch {
    return {
      summary: {
        available: false,
        total: 0,
        passed: 0,
        failed: 0,
        skipped: 0,
        flaky: 0,
        durationMs: 0,
        startTime: null,
        specs: [],
      },
      attachmentNameBySha1,
    };
  }
}

function normalizeCoverageMetric(raw: unknown): CoverageMetric {
  const obj = (raw ?? {}) as Partial<CoverageMetric>;
  return {
    total: typeof obj.total === "number" ? obj.total : 0,
    covered: typeof obj.covered === "number" ? obj.covered : 0,
    skipped: typeof obj.skipped === "number" ? obj.skipped : 0,
    pct: typeof obj.pct === "number" ? obj.pct : 0,
  };
}

function collectCoverageSummaries(projectDir: string): CoveragePackageSummary[] {
  const candidateRoots = [
    path.join(projectDir, "packages"),
    path.join(projectDir, "examples", "reference-app", "packages"),
  ];

  const results: CoveragePackageSummary[] = [];
  const seen = new Set<string>();

  for (const packagesDir of candidateRoots) {
    if (!fs.existsSync(packagesDir)) {
      continue;
    }

    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(packagesDir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!entry.isDirectory() || seen.has(entry.name)) {
        continue;
      }
      const summaryPath = path.join(
        packagesDir,
        entry.name,
        "coverage",
        "coverage-summary.json",
      );
      if (!fs.existsSync(summaryPath)) {
        continue;
      }

      try {
        const parsed = JSON.parse(fs.readFileSync(summaryPath, "utf8")) as {
          total?: {
            lines?: unknown;
            statements?: unknown;
            functions?: unknown;
            branches?: unknown;
          };
        };
        const lines = normalizeCoverageMetric(parsed.total?.lines);
        const statements = normalizeCoverageMetric(parsed.total?.statements);
        const functions = normalizeCoverageMetric(parsed.total?.functions);
        const branches = normalizeCoverageMetric(parsed.total?.branches);
        const meetsThreshold =
          lines.pct >= COVERAGE_THRESHOLD_PCT &&
          statements.pct >= COVERAGE_THRESHOLD_PCT &&
          functions.pct >= COVERAGE_THRESHOLD_PCT &&
          branches.pct >= COVERAGE_THRESHOLD_PCT;

        seen.add(entry.name);
        results.push({
          packageName: entry.name,
          lines,
          statements,
          functions,
          branches,
          meetsThreshold,
        });
      } catch {
        // Ignore malformed coverage summary
      }
    }
  }

  return results.sort((a, b) => a.packageName.localeCompare(b.packageName));
}

function inferViewport(label: string): MediaArtifact["viewport"] {
  if (/mobile|390|iphone|android/i.test(label)) {
    return "mobile";
  }
  if (/desktop|1280|1440|1920/i.test(label)) {
    return "desktop";
  }
  return "other";
}

function walkFiles(dirPath: string): string[] {
  if (!fs.existsSync(dirPath)) {
    return [];
  }
  const files: string[] = [];
  const stack = [dirPath];

  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) {
      continue;
    }
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile()) {
        files.push(fullPath);
      }
    }
  }
  return files;
}

function collectMediaArtifacts(
  projectDir: string,
  attachmentNameBySha1: Map<string, string>,
): MediaArtifact[] {
  const artifacts: MediaArtifact[] = [];
  const seenRelativePaths = new Set<string>();

  const pushArtifact = (
    absPath: string,
    overrideName?: string,
  ): void => {
    const ext = path.extname(absPath).toLowerCase();
    if (ext !== ".png" && ext !== ".webm") {
      return;
    }
    const relativePath = path
      .relative(projectDir, absPath)
      .split(path.sep)
      .join("/");
    if (seenRelativePaths.has(relativePath)) {
      return;
    }
    seenRelativePaths.add(relativePath);

    let stat: fs.Stats;
    try {
      stat = fs.statSync(absPath);
    } catch {
      return;
    }

    const kind: MediaArtifact["kind"] = ext === ".png" ? "screenshot" : "video";
    const baseName = overrideName || path.basename(absPath);
    const parentName = path.basename(path.dirname(absPath));
    const displayName =
      overrideName ??
      (kind === "video" && parentName !== "test-results"
        ? `${parentName} / ${baseName}`
        : baseName);
    const viewport: MediaArtifact["viewport"] =
      kind === "screenshot" ? inferViewport(`${baseName} ${relativePath}`) : "other";
    const id = crypto
      .createHash("sha1")
      .update(relativePath)
      .digest("hex")
      .slice(0, 12);
    const url = `/api/media?projectDir=${encodeURIComponent(projectDir)}&file=${encodeURIComponent(relativePath)}`;

    artifacts.push({
      id,
      name: displayName,
      kind,
      viewport,
      relativePath,
      url,
      sizeBytes: stat.size,
      modifiedAt: stat.mtime.toISOString(),
    });
  };

  // 1. Scan test-results/ for .png and .webm
  const testResultsDir = path.join(projectDir, "test-results");
  for (const filePath of walkFiles(testResultsDir)) {
    pushArtifact(filePath);
  }

  // 2. Scan playwright-report/data/ for .png screenshots (matched with e2e-results attachment names)
  const reportDataDir = path.join(projectDir, "playwright-report", "data");
  for (const filePath of walkFiles(reportDataDir)) {
    if (path.extname(filePath).toLowerCase() !== ".png") {
      continue;
    }
    const hashName = path.basename(filePath, ".png");
    const friendlyName = attachmentNameBySha1.get(hashName);
    pushArtifact(filePath, friendlyName ? `${friendlyName}.png` : undefined);
  }

  return artifacts.sort((a, b) => {
    if (a.kind !== b.kind) {
      return a.kind === "screenshot" ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  });
}

function extractMarkdownTitle(content: string, fallback: string): string {
  const match = content.match(/^#\s+(.+)$/m);
  return match?.[1]?.trim() || fallback;
}

function collectAcceptanceDocs(projectDir: string): AcceptanceDoc[] {
  const docs: AcceptanceDoc[] = [];

  const batchesDir = path.join(projectDir, "docs", "batches");
  if (fs.existsSync(batchesDir)) {
    try {
      const files = fs
        .readdirSync(batchesDir)
        .filter((f) => f.endsWith(".md"))
        .sort();
      for (const fileName of files) {
        const fullPath = path.join(batchesDir, fileName);
        const stat = fs.statSync(fullPath);
        if (!stat.isFile()) {
          continue;
        }
        const content = fs.readFileSync(fullPath, "utf8");
        const relativePath = `docs/batches/${fileName}`;
        docs.push({
          id: path.basename(fileName, ".md"),
          title: extractMarkdownTitle(content, fileName),
          relativePath,
          kind: "batch",
          content,
          modifiedAt: stat.mtime.toISOString(),
        });
      }
    } catch {
      // Ignore unreadable batches dir
    }
  }

  const templatePath = path.join(projectDir, "docs", "ACCEPTANCE_TEMPLATE.md");
  if (fs.existsSync(templatePath)) {
    try {
      const stat = fs.statSync(templatePath);
      if (stat.isFile()) {
        const content = fs.readFileSync(templatePath, "utf8");
        docs.push({
          id: "acceptance-template",
          title: extractMarkdownTitle(content, "ACCEPTANCE_TEMPLATE.md"),
          relativePath: "docs/ACCEPTANCE_TEMPLATE.md",
          kind: "template",
          content,
          modifiedAt: stat.mtime.toISOString(),
        });
      }
    } catch {
      // Ignore unreadable template
    }
  }

  return docs;
}

function collectOpenApiSpec(projectDir: string): Record<string, unknown> | null {
  const candidatePaths = [
    path.join(projectDir, "packages", "api", "openapi.json"),
    path.join(projectDir, "examples", "reference-app", "packages", "api", "openapi.json"),
    path.join(projectDir, "openapi.json"),
  ];
  const openapiPath = candidatePaths.find((candidate) => fs.existsSync(candidate));
  if (!openapiPath) {
    return null;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(openapiPath, "utf8")) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Ignore malformed OpenAPI file
  }
  return null;
}

function buildOverview(projectDir: string): OverviewResponse {
  const { summary: e2e, attachmentNameBySha1 } = collectE2EResults(projectDir);

  return {
    projectDir,
    projectName: readProjectName(projectDir),
    generatedAt: new Date().toISOString(),
    git: collectGitStatus(projectDir),
    integrity: collectIntegrityStatus(projectDir),
    e2e,
    coverage: collectCoverageSummaries(projectDir),
    media: collectMediaArtifacts(projectDir, attachmentNameBySha1),
    docs: collectAcceptanceDocs(projectDir),
    openapi: collectOpenApiSpec(projectDir),
    previewLinks: {
      webUrl: "http://127.0.0.1:4173",
      storybookUrl: "http://127.0.0.1:6006",
      playwrightReportUrl: "http://127.0.0.1:9323",
    },
    defaultChecklist: DEFAULT_CHECKLIST.map((item) => ({ ...item })),
    allowedScripts: [...ALLOWED_SCRIPTS],
  };
}

function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case ".html":
      return "text/html; charset=utf-8";
    case ".js":
    case ".mjs":
      return "application/javascript; charset=utf-8";
    case ".css":
      return "text/css; charset=utf-8";
    case ".json":
      return "application/json; charset=utf-8";
    case ".svg":
      return "image/svg+xml";
    case ".png":
      return "image/png";
    case ".webm":
      return "video/webm";
    case ".ico":
      return "image/x-icon";
    case ".woff2":
      return "font/woff2";
    default:
      return "application/octet-stream";
  }
}

function streamMediaFile(
  req: IncomingMessage,
  res: ServerResponse,
  filePath: string,
  contentType: string,
): void {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(filePath);
    if (!stat.isFile()) {
      sendJson(res, 404, { error: "Media file not found" });
      return;
    }
  } catch {
    sendJson(res, 404, { error: "Media file not found" });
    return;
  }

  const rangeHeader = req.headers.range;
  if (rangeHeader && rangeHeader.startsWith("bytes=")) {
    const [startStr, endStr] = rangeHeader.replace("bytes=", "").split("-");
    const start = startStr ? Number.parseInt(startStr, 10) : 0;
    const end = endStr ? Number.parseInt(endStr, 10) : stat.size - 1;

    if (
      Number.isNaN(start) ||
      Number.isNaN(end) ||
      start < 0 ||
      end >= stat.size ||
      start > end
    ) {
      res.writeHead(416, {
        "Content-Range": `bytes */${stat.size}`,
      });
      res.end();
      return;
    }

    res.writeHead(206, {
      "Content-Type": contentType,
      "Content-Length": end - start + 1,
      "Content-Range": `bytes ${start}-${end}/${stat.size}`,
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-cache",
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    "Content-Type": contentType,
    "Content-Length": stat.size,
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-cache",
  });
  fs.createReadStream(filePath).pipe(res);
}

function buildSignoffMarkdown(params: {
  batchId: string;
  reviewer: string;
  checklist: ChecklistItem[];
  notes: string;
  projectDir: string;
  savedAt: string;
}): string {
  const checkedCount = params.checklist.filter((item) => item.checked).length;
  const lines: string[] = [
    `# 批次簽核報告：${params.batchId}`,
    "",
    `- **審查人**：${params.reviewer}`,
    `- **簽核時間**：${params.savedAt}`,
    `- **目標專案**：\`${params.projectDir}\``,
    `- **必簽項目進度**：${checkedCount} / ${params.checklist.length}`,
    "",
    "## 必簽檢核清單",
    "",
    ...params.checklist.map(
      (item) => `- [${item.checked ? "x" : " "}] ${item.label}`,
    ),
    "",
    "## 備註",
    "",
    params.notes.trim().length > 0 ? params.notes.trim() : "_無額外備註_",
    "",
  ];
  return lines.join("\n");
}

export function createDashboardServer(
  options: DashboardServerOptions = {},
): http.Server {
  const defaultProjectDir = path.resolve(
    options.defaultProjectDir ?? DEFAULT_REPO_ROOT,
  );
  const staticDir = path.resolve(options.staticDir ?? DEFAULT_STATIC_DIR);
  const runs = new Map<string, RunSession>();

  const emitRunEvent = (session: RunSession, event: RunEvent): void => {
    session.events.push(event);
    for (const listener of session.listeners) {
      listener(event);
    }
  };

  const server = http.createServer(async (req, res) => {
    const method = req.method ?? "GET";
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const pathname = url.pathname;

    // GET /api/health
    if (method === "GET" && pathname === "/api/health") {
      sendJson(res, 200, { ok: true, service: "@front-test/dashboard" });
      return;
    }

    // GET /api/overview?projectDir=...
    if (method === "GET" && pathname === "/api/overview") {
      const validated = resolveValidatedProjectDir(
        url.searchParams.get("projectDir"),
        defaultProjectDir,
      );
      if (!validated.ok) {
        sendJson(res, 400, { error: validated.error });
        return;
      }

      const overview = buildOverview(validated.dir);
      sendJson(res, 200, overview);
      return;
    }

    // GET /api/media?projectDir=...&file=...
    if (method === "GET" && pathname === "/api/media") {
      const validated = resolveValidatedProjectDir(
        url.searchParams.get("projectDir"),
        defaultProjectDir,
      );
      if (!validated.ok) {
        sendJson(res, 400, { error: validated.error });
        return;
      }

      const fileParam = url.searchParams.get("file");
      if (!fileParam || fileParam.trim().length === 0) {
        sendJson(res, 400, { error: "Missing required query param: file" });
        return;
      }

      const testResultsRoot = path.resolve(validated.dir, "test-results");
      const playwrightReportRoot = path.resolve(
        validated.dir,
        "playwright-report",
      );
      const resolvedTarget = path.resolve(validated.dir, fileParam);

      const allowedByLexicalPath =
        isPathInsideDir(resolvedTarget, testResultsRoot) ||
        isPathInsideDir(resolvedTarget, playwrightReportRoot);

      if (!allowedByLexicalPath) {
        sendJson(res, 403, {
          error:
            "Forbidden: media path must stay within test-results/ or playwright-report/",
        });
        return;
      }

      const ext = path.extname(resolvedTarget).toLowerCase();
      if (ext !== ".png" && ext !== ".webm") {
        sendJson(res, 403, {
          error: "Forbidden: only .png and .webm media files are permitted",
        });
        return;
      }

      if (!fs.existsSync(resolvedTarget)) {
        sendJson(res, 404, { error: "Media file not found" });
        return;
      }

      // Guard against symlink escape
      const realTarget = fs.realpathSync(resolvedTarget);
      const realTestResultsRoot = fs.existsSync(testResultsRoot)
        ? fs.realpathSync(testResultsRoot)
        : testResultsRoot;
      const realReportRoot = fs.existsSync(playwrightReportRoot)
        ? fs.realpathSync(playwrightReportRoot)
        : playwrightReportRoot;

      if (
        !isPathInsideDir(realTarget, realTestResultsRoot) &&
        !isPathInsideDir(realTarget, realReportRoot)
      ) {
        sendJson(res, 403, {
          error: "Forbidden: symlink target outside allowed directories",
        });
        return;
      }

      streamMediaFile(
        req,
        res,
        realTarget,
        ext === ".png" ? "image/png" : "video/webm",
      );
      return;
    }

    // POST /api/run
    if (method === "POST" && pathname === "/api/run") {
      let body: unknown;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        if (err instanceof Error && err.message === "PAYLOAD_TOO_LARGE") {
          sendJson(res, 413, { error: "Payload too large" });
          return;
        }
        sendJson(res, 400, { error: "Invalid JSON body" });
        return;
      }

      const parsed = runRequestSchema.safeParse(body);
      if (!parsed.success) {
        sendJson(res, 400, {
          error: "Invalid run request",
          details: parsed.error.flatten(),
        });
        return;
      }

      if (!ALLOWED_SCRIPT_SET.has(parsed.data.script)) {
        sendJson(res, 400, {
          error: `Script "${parsed.data.script}" is not allowed`,
          allowedScripts: ALLOWED_SCRIPTS,
        });
        return;
      }

      const validated = resolveValidatedProjectDir(
        parsed.data.projectDir,
        defaultProjectDir,
      );
      if (!validated.ok) {
        sendJson(res, 400, { error: validated.error });
        return;
      }

      const script = parsed.data.script as AllowedScript;
      const runId = crypto.randomUUID();
      const startedAt = new Date().toISOString();
      const startedMs = Date.now();

      const session: RunSession = {
        runId,
        script,
        projectDir: validated.dir,
        startedAt,
        events: [],
        listeners: new Set(),
        done: false,
      };
      runs.set(runId, session);

      emitRunEvent(session, {
        runId,
        type: "start",
        data: `$ pnpm run ${script} (cwd: ${validated.dir})\n`,
        timestamp: startedAt,
      });

      const child = spawn("pnpm", ["run", script], {
        cwd: validated.dir,
        env: {
          ...process.env,
          FORCE_COLOR: "0",
        },
        stdio: ["ignore", "pipe", "pipe"],
      });

      child.stdout.on("data", (chunk: Buffer) => {
        emitRunEvent(session, {
          runId,
          type: "stdout",
          data: chunk.toString("utf8"),
          timestamp: new Date().toISOString(),
        });
      });

      child.stderr.on("data", (chunk: Buffer) => {
        emitRunEvent(session, {
          runId,
          type: "stderr",
          data: chunk.toString("utf8"),
          timestamp: new Date().toISOString(),
        });
      });

      const finalize = (
        type: "exit" | "error",
        data: string,
        exitCode: number | null,
      ): void => {
        if (session.done) {
          return;
        }
        session.done = true;
        emitRunEvent(session, {
          runId,
          type,
          data,
          timestamp: new Date().toISOString(),
          exitCode,
          durationMs: Date.now() - startedMs,
        });
        const cleanupTimer = setTimeout(() => {
          runs.delete(runId);
        }, RUN_RETENTION_MS);
        cleanupTimer.unref();
      };

      child.on("error", (err) => {
        finalize("error", `Failed to spawn pnpm: ${err.message}\n`, 1);
      });

      child.on("close", (code) => {
        const exitCode = code ?? 1;
        finalize(
          "exit",
          exitCode === 0
            ? `\n[DONE] pnpm run ${script} exited with code 0\n`
            : `\n[FAILED] pnpm run ${script} exited with code ${exitCode}\n`,
          exitCode,
        );
      });

      const response: RunStartResponse = {
        runId,
        script,
        projectDir: validated.dir,
        startedAt,
      };
      sendJson(res, 200, response);
      return;
    }

    // GET /api/run/:runId/stream
    const streamMatch = pathname.match(/^\/api\/run\/([^/]+)\/stream$/);
    if (method === "GET" && streamMatch) {
      const runId = decodeURIComponent(streamMatch[1] ?? "");
      const session = runs.get(runId);
      if (!session) {
        sendJson(res, 404, { error: `Run session not found: ${runId}` });
        return;
      }

      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      });

      const writeEvent = (event: RunEvent): void => {
        res.write(`data: ${JSON.stringify(event)}\n\n`);
      };

      for (const pastEvent of session.events) {
        writeEvent(pastEvent);
      }

      if (session.done) {
        res.end();
        return;
      }

      const listener = (event: RunEvent): void => {
        writeEvent(event);
        if (event.type === "exit" || event.type === "error") {
          session.listeners.delete(listener);
          res.end();
        }
      };

      session.listeners.add(listener);
      req.on("close", () => {
        session.listeners.delete(listener);
      });
      return;
    }

    // POST /api/signoff
    if (method === "POST" && pathname === "/api/signoff") {
      let body: unknown;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        if (err instanceof Error && err.message === "PAYLOAD_TOO_LARGE") {
          sendJson(res, 413, { error: "Payload too large" });
          return;
        }
        sendJson(res, 400, { error: "Invalid JSON body" });
        return;
      }

      const parsed = signoffRequestSchema.safeParse(body);
      if (!parsed.success) {
        sendJson(res, 400, {
          error: "Invalid signoff payload",
          details: parsed.error.flatten(),
        });
        return;
      }

      const validated = resolveValidatedProjectDir(
        parsed.data.projectDir,
        defaultProjectDir,
      );
      if (!validated.ok) {
        sendJson(res, 400, { error: validated.error });
        return;
      }

      const safeBatchId =
        parsed.data.batchId
          .replace(/[^a-zA-Z0-9_-]+/g, "-")
          .replace(/^-+|-+$/g, "") || "batch";
      const savedAt = new Date().toISOString();
      const timestamp = savedAt.replace(/[:.]/g, "-");
      const reportsDir = path.join(validated.dir, "docs", "reports");
      fs.mkdirSync(reportsDir, { recursive: true });

      const fileName = `signoff-${safeBatchId}-${timestamp}.md`;
      const filePath = path.join(reportsDir, fileName);
      const relativePath = `docs/reports/${fileName}`;
      const markdown = buildSignoffMarkdown({
        batchId: parsed.data.batchId,
        reviewer: parsed.data.reviewer,
        checklist: parsed.data.checklist,
        notes: parsed.data.notes,
        projectDir: validated.dir,
        savedAt,
      });

      fs.writeFileSync(filePath, markdown, "utf8");

      const response: SignoffResponse = {
        ok: true,
        filePath,
        relativePath,
        markdown,
        savedAt,
      };
      sendJson(res, 200, response);
      return;
    }

    // POST /api/plan
    if (method === "POST" && pathname === "/api/plan") {
      let body: unknown;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        if (err instanceof Error && err.message === "PAYLOAD_TOO_LARGE") {
          sendJson(res, 413, { error: "Payload too large" });
          return;
        }
        sendJson(res, 400, { error: "Invalid JSON body" });
        return;
      }

      const parsed = planRequestSchema.safeParse(body);
      if (!parsed.success) {
        sendJson(res, 400, {
          error: "Invalid plan request",
          details: parsed.error.flatten(),
        });
        return;
      }

      const validated = resolveExistingDirectory(
        parsed.data.projectDir,
        defaultProjectDir,
      );
      if (!validated.ok) {
        sendJson(res, 400, { error: validated.error });
        return;
      }

      try {
        const plannerPath = path.join(DEFAULT_REPO_ROOT, "src", "planner.mjs");
        const plannerMod = (await import(pathToFileURL(plannerPath).href)) as {
          planProject: (
            targetDir: string,
            options?: { write?: boolean; outDir?: string },
          ) => RawPlannerResult;
        };

        const raw = plannerMod.planProject(validated.dir, { write: true });
        const formsCount = raw.interactiveElements.forms;
        const buttonsCount = raw.interactiveElements.buttons;
        const testIds = raw.interactiveElements.testIds;
        const ariaLabels = raw.interactiveElements.ariaLabels;

        const response: PlanProjectResponse = {
          ok: true,
          projectDir: raw.projectDir,
          projectName: raw.projectName,
          framework: raw.framework,
          packageManager: raw.packageManager,
          routes: raw.routes,
          routeCount: raw.routes.length,
          formsCount,
          buttonsCount,
          testIds,
          ariaLabels,
          interactiveCount:
            formsCount + buttonsCount + testIds.length + ariaLabels.length,
          apiEndpoints: raw.apiEndpoints,
          apiCount: raw.apiEndpoints.length,
          outDir: raw.outDir,
          planFilePath: raw.files.planPath,
          specFilePath: raw.files.specPath,
          planMarkdown: raw.planMarkdown,
          generatedSpec: raw.generatedSpec,
        };
        sendJson(res, 200, response);
      } catch (err) {
        sendJson(res, 500, {
          error: err instanceof Error ? err.message : String(err),
        });
      }
      return;
    }

    // POST /api/audit-url
    if (method === "POST" && pathname === "/api/audit-url") {
      let body: unknown;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        if (err instanceof Error && err.message === "PAYLOAD_TOO_LARGE") {
          sendJson(res, 413, { error: "Payload too large" });
          return;
        }
        sendJson(res, 400, { error: "Invalid JSON body" });
        return;
      }

      const parsed = auditUrlRequestSchema.safeParse(body);
      if (!parsed.success) {
        sendJson(res, 400, {
          error: "Invalid audit-url request",
          details: parsed.error.flatten(),
        });
        return;
      }

      const urlCheck = validateHttpUrl(parsed.data.url);
      if (!urlCheck.ok) {
        sendJson(res, 400, { error: urlCheck.error });
        return;
      }

      const validatedDir = resolveValidatedProjectDir(
        parsed.data.projectDir,
        defaultProjectDir,
      );
      if (!validatedDir.ok) {
        sendJson(res, 400, { error: validatedDir.error });
        return;
      }

      try {
        const urlRunnerPath = path.join(
          DEFAULT_REPO_ROOT,
          "src",
          "urlRunner.mjs",
        );
        const urlRunnerMod = (await import(
          pathToFileURL(urlRunnerPath).href
        )) as {
          runUrlAudit: (
            targetUrl: string,
            options?: { maxPages?: number; outDir?: string },
          ) => Promise<RawUrlAuditResult>;
        };

        const outDir = path.join(
          validatedDir.dir,
          "test-results",
          "url-audit",
        );
        const raw = await urlRunnerMod.runUrlAudit(urlCheck.url, {
          maxPages: parsed.data.maxPages ?? 3,
          outDir,
        });

        const cacheBust = Date.now();
        const screenshots: UrlAuditScreenshot[] = [];
        const addShot = (
          absPath: string | null,
          viewport: "desktop" | "mobile",
          label: string,
        ): void => {
          if (!absPath || !fs.existsSync(absPath)) return;
          const relativePath = path
            .relative(validatedDir.dir, absPath)
            .split(path.sep)
            .join("/");
          screenshots.push({
            label,
            viewport,
            relativePath,
            url: `/api/media?projectDir=${encodeURIComponent(validatedDir.dir)}&file=${encodeURIComponent(relativePath)}&t=${cacheBust}`,
          });
        };

        addShot(raw.screenshots.desktop, "desktop", "首頁桌機截圖 (1280×800)");
        addShot(raw.screenshots.mobile, "mobile", "首頁手機截圖 (390×844)");

        const a11yChecked = Boolean(raw.summary.a11yEnabled);
        const pages: UrlAuditPageResult[] = raw.pages.map((p) => ({
          url: p.url,
          status: p.status,
          ok: p.ok,
          pageErrors: p.pageErrors,
          consoleErrors: p.consoleErrors,
          serverErrors: p.serverErrors,
          requestFailures: p.requestFailed,
          brokenImages: p.brokenImages,
          desktopOverflowPx: Math.max(
            0,
            p.overflow.desktop.scrollWidth - p.overflow.desktop.clientWidth,
          ),
          mobileOverflowPx: Math.max(
            0,
            p.overflow.mobile.scrollWidth - p.overflow.mobile.clientWidth,
          ),
          desktopHasOverflow: p.overflow.desktop.hasOverflow,
          mobileHasOverflow: p.overflow.mobile.hasOverflow,
          a11yViolations: p.a11yViolations.map((v) => ({
            id: v.id,
            impact: v.impact,
            description: v.description,
            nodesCount: v.nodesCount,
          })),
          a11yChecked,
        }));

        const response: UrlAuditResponse = {
          ok: raw.ok,
          url: raw.url,
          projectDir: validatedDir.dir,
          durationMs: raw.durationMs,
          summary: {
            totalPages: raw.summary.totalPages,
            passedPages: raw.summary.passedPages,
            failedPages: raw.summary.failedPages,
            pageErrors: raw.summary.totalPageErrors,
            consoleErrors: raw.summary.totalConsoleErrors,
            serverErrors: raw.summary.totalServerErrors,
            requestFailures: raw.summary.totalRequestFailed,
            brokenImages: raw.summary.totalBrokenImages,
            desktopOverflowPages: pages.filter((p) => p.desktopHasOverflow)
              .length,
            mobileOverflowPages: pages.filter((p) => p.mobileHasOverflow)
              .length,
            a11yViolations: raw.summary.totalA11yViolations,
          },
          pages,
          screenshots,
          reportPath: raw.reportPath,
        };
        sendJson(res, 200, response);
      } catch (err) {
        sendJson(res, 500, {
          error: err instanceof Error ? err.message : String(err),
        });
      }
      return;
    }

    // Unknown API route
    if (pathname.startsWith("/api/")) {
      sendJson(res, 404, { error: `API route not found: ${method} ${pathname}` });
      return;
    }

    // Static assets & SPA fallback from apps/dashboard/dist
    if (method === "GET" && fs.existsSync(staticDir)) {
      const requestedPath =
        pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
      const candidatePath = path.resolve(staticDir, requestedPath);

      if (
        isPathInsideDir(candidatePath, staticDir) &&
        fs.existsSync(candidatePath) &&
        fs.statSync(candidatePath).isFile()
      ) {
        const content = fs.readFileSync(candidatePath);
        res.writeHead(200, {
          "Content-Type": getMimeType(candidatePath),
          "Content-Length": content.length,
        });
        res.end(content);
        return;
      }

      const indexPath = path.join(staticDir, "index.html");
      if (fs.existsSync(indexPath) && fs.statSync(indexPath).isFile()) {
        const html = fs.readFileSync(indexPath);
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Length": html.length,
        });
        res.end(html);
        return;
      }
    }

    sendJson(res, 404, {
      error: "Not found (build dashboard frontend with `pnpm --filter @front-test/dashboard build`)",
    });
  });

  return server;
}

export async function startDashboardServer(options?: {
  port?: number;
  host?: string;
  defaultProjectDir?: string;
  staticDir?: string;
}): Promise<{ server: http.Server; url: string; port: number }> {
  const host = options?.host ?? "127.0.0.1";
  const port = options?.port ?? 4180;
  const server = createDashboardServer({
    defaultProjectDir: options?.defaultProjectDir,
    staticDir: options?.staticDir,
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });

  const address = server.address();
  const actualPort =
    typeof address === "object" && address !== null ? address.port : port;
  return {
    server,
    port: actualPort,
    url: `http://${host}:${actualPort}`,
  };
}
