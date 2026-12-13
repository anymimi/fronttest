export type AllowedScript =
  | "verify"
  | "check:integrity"
  | "typecheck"
  | "lint"
  | "build"
  | "test:scripts"
  | "test:unit"
  | "test:db"
  | "test:ui"
  | "test:e2e"
  | "test:coverage"
  | "report:acceptance";

export const ALLOWED_SCRIPTS: readonly AllowedScript[] = [
  "verify",
  "check:integrity",
  "typecheck",
  "lint",
  "build",
  "test:scripts",
  "test:unit",
  "test:db",
  "test:ui",
  "test:e2e",
  "test:coverage",
  "report:acceptance",
] as const;

export interface GitStatusInfo {
  isRepo: boolean;
  branch: string;
  commit: string;
  commitShort: string;
  clean: boolean;
  changedFilesCount: number;
}

export interface IntegrityStatus {
  available: boolean;
  passed: boolean;
  summary: string;
  checkedAt: string;
}

export interface E2ESpecItem {
  title: string;
  suite: string;
  file: string;
  ok: boolean;
  status: "passed" | "failed" | "skipped" | "flaky";
  durationMs: number;
}

export interface E2ESummary {
  available: boolean;
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  flaky: number;
  durationMs: number;
  startTime: string | null;
  specs: E2ESpecItem[];
}

export interface CoverageMetric {
  total: number;
  covered: number;
  skipped: number;
  pct: number;
}

export interface CoveragePackageSummary {
  packageName: string;
  lines: CoverageMetric;
  statements: CoverageMetric;
  functions: CoverageMetric;
  branches: CoverageMetric;
  meetsThreshold: boolean;
}

export interface MediaArtifact {
  id: string;
  name: string;
  kind: "screenshot" | "video";
  viewport: "desktop" | "mobile" | "other";
  relativePath: string;
  url: string;
  sizeBytes: number;
  modifiedAt: string;
}

export interface AcceptanceDoc {
  id: string;
  title: string;
  relativePath: string;
  kind: "batch" | "template";
  content: string;
  modifiedAt: string;
}

export interface PreviewLinks {
  webUrl: string;
  storybookUrl: string;
  playwrightReportUrl: string;
}

export interface ChecklistItem {
  id: string;
  label: string;
  checked: boolean;
}

export interface OverviewResponse {
  projectDir: string;
  projectName: string;
  generatedAt: string;
  git: GitStatusInfo;
  integrity: IntegrityStatus;
  e2e: E2ESummary;
  coverage: CoveragePackageSummary[];
  media: MediaArtifact[];
  docs: AcceptanceDoc[];
  openapi: Record<string, unknown> | null;
  previewLinks: PreviewLinks;
  defaultChecklist: ChecklistItem[];
  allowedScripts: AllowedScript[];
}

export interface RunStartResponse {
  runId: string;
  script: AllowedScript;
  projectDir: string;
  startedAt: string;
}

export interface RunEvent {
  runId: string;
  type: "start" | "stdout" | "stderr" | "exit" | "error";
  data: string;
  timestamp: string;
  exitCode?: number | null;
  durationMs?: number;
}

export interface SignoffPayload {
  batchId: string;
  reviewer: string;
  checklist: ChecklistItem[];
  notes: string;
  projectDir?: string;
}

export interface SignoffResponse {
  ok: true;
  filePath: string;
  relativePath: string;
  markdown: string;
  savedAt: string;
}

export interface PlanProjectResponse {
  ok: true;
  projectDir: string;
  projectName: string;
  framework: string;
  packageManager: string;
  routes: string[];
  routeCount: number;
  formsCount: number;
  buttonsCount: number;
  testIds: string[];
  ariaLabels: string[];
  interactiveCount: number;
  apiEndpoints: string[];
  apiCount: number;
  outDir: string;
  planFilePath: string | null;
  specFilePath: string | null;
  planMarkdown: string;
  generatedSpec: string;
}

export interface UrlAuditA11yViolation {
  id: string;
  impact: string;
  description: string;
  nodesCount: number;
}

export interface UrlAuditPageResult {
  url: string;
  status: number | null;
  ok: boolean;
  pageErrors: string[];
  consoleErrors: string[];
  serverErrors: string[];
  requestFailures: string[];
  brokenImages: string[];
  desktopOverflowPx: number;
  mobileOverflowPx: number;
  desktopHasOverflow: boolean;
  mobileHasOverflow: boolean;
  a11yViolations: UrlAuditA11yViolation[];
  a11yChecked: boolean;
}

export interface UrlAuditScreenshot {
  label: string;
  viewport: "desktop" | "mobile" | "other";
  relativePath: string;
  url: string;
}

export interface UrlAuditSummary {
  totalPages: number;
  passedPages: number;
  failedPages: number;
  pageErrors: number;
  consoleErrors: number;
  serverErrors: number;
  requestFailures: number;
  brokenImages: number;
  desktopOverflowPages: number;
  mobileOverflowPages: number;
  a11yViolations: number;
}

export interface UrlAuditResponse {
  ok: boolean;
  url: string;
  projectDir: string;
  durationMs: number;
  summary: UrlAuditSummary;
  pages: UrlAuditPageResult[];
  screenshots: UrlAuditScreenshot[];
  reportPath: string | null;
}
