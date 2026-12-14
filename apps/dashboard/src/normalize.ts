/**
 * Normalize core run records / reports into the dashboard view models.
 * Pure functions: no fs access beyond what the caller passes in.
 */
import type { RawRun } from "./core.js";
import {
  SEVERITIES,
  emptySeverityCounts,
  type IssueView,
  type PageView,
  type PlanView,
  type RunListItem,
  type ScreenshotView,
  type Severity,
} from "./types.js";

type Obj = Record<string, unknown>;

function isObj(value: unknown): value is Obj {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function str(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return null;
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function strList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (isObj(item) ? str(item["path"] ?? item["url"] ?? item["route"]) : str(item)))
    .filter((v): v is string => v !== null);
}

export function artifactUrl(runId: string, relPath: string): string {
  const encoded = relPath
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `/api/runs/${encodeURIComponent(runId)}/artifacts/${encoded}`;
}

export function toListItem(run: RawRun): RunListItem {
  const summary = isObj(run.summary) ? run.summary : {};
  const bySeverity = emptySeverityCounts();
  const rawSeverity = isObj(summary["bySeverity"]) ? (summary["bySeverity"] as Obj) : {};
  for (const s of SEVERITIES) bySeverity[s] = num(rawSeverity[s]) ?? 0;
  const totalFromSeverity = SEVERITIES.reduce((sum, s) => sum + bySeverity[s], 0);
  const pages = num(summary["pagesTotal"]) ?? 0;
  const passedPages = num(summary["pagesPassed"]) ?? 0;
  const error =
    typeof run.error === "string"
      ? run.error
      : isObj(run.error)
        ? (str(run.error["message"]) ?? JSON.stringify(run.error))
        : null;

  return {
    id: run.id,
    type: run.type,
    target: run.target,
    status: run.status,
    lang: run.lang ?? "en",
    createdAt: run.createdAt ?? null,
    startedAt: run.startedAt ?? null,
    finishedAt: run.finishedAt ?? null,
    durationMs: run.durationMs ?? null,
    summary: {
      totalIssues: num(summary["totalIssues"]) ?? totalFromSeverity,
      bySeverity,
      pages,
      passedPages,
      failedPages: Math.max(0, pages - passedPages),
    },
    error,
  };
}

function toSeverity(value: unknown): Severity {
  return SEVERITIES.includes(value as Severity) ? (value as Severity) : "minor";
}

export function normalizeIssues(raw: unknown): IssueView[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isObj).map((issue, index) => ({
    id: str(issue["id"]) ?? `issue-${index + 1}`,
    severity: toSeverity(issue["severity"]),
    category: str(issue["category"]) ?? "other",
    page: str(issue["page"]),
    viewport: str(issue["viewport"]),
    message: str(issue["message"]) ?? "",
    evidence: str(issue["evidence"]),
    suggestion: str(issue["suggestion"]),
    rule: str(issue["rule"]),
    fingerprint: str(issue["fingerprint"]),
  }));
}

export function normalizePages(raw: unknown, issues: IssueView[]): PageView[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isObj).map((page) => {
    const url = str(page["url"]) ?? "";
    return {
      url,
      status: num(page["status"]),
      ok: page["ok"] === true,
      issueCount: issues.filter((i) => i.page === url).length,
    };
  });
}

function viewportFromName(name: string): ScreenshotView["viewport"] {
  const lower = name.toLowerCase();
  if (lower.includes("mobile")) return "mobile";
  if (lower.includes("desktop")) return "desktop";
  return "other";
}

/**
 * Build screenshot views from the run's registered PNG artifacts. When the
 * report pages reference screenshot paths, the page URL is attached so the UI
 * can pair desktop and mobile shots per page.
 */
export function collectScreenshots(
  run: RawRun,
  reportPages: unknown,
  runDirAbs: string,
): ScreenshotView[] {
  const pageByPath = new Map<string, string>();
  if (Array.isArray(reportPages)) {
    for (const page of reportPages.filter(isObj)) {
      const url = str(page["url"]);
      const shots = page["screenshots"];
      if (!url || !isObj(shots)) continue;
      for (const value of Object.values(shots)) {
        const p = str(value);
        if (!p) continue;
        const rel = p.startsWith(runDirAbs) ? p.slice(runDirAbs.length) : p;
        pageByPath.set(rel.replace(/\\/g, "/").replace(/^\/+/, ""), url);
      }
    }
  }

  return (run.artifacts ?? [])
    .filter((a) => /\.(png|jpe?g)$/i.test(a.path))
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((a) => {
      const base = a.path.split("/").pop() ?? a.path;
      const page = pageByPath.get(a.path) ?? null;
      const groupKey = page ?? base.replace(/[-_.]?(desktop|mobile)\.(png|jpe?g)$/i, "");
      return {
        page: page ?? groupKey,
        viewport: viewportFromName(base),
        label: base,
        url: artifactUrl(run.id, a.path),
      };
    });
}

export function normalizePlan(
  rawPlan: unknown,
  markdown: string | null,
  spec: string | null,
): PlanView | null {
  if (!isObj(rawPlan) && markdown === null && spec === null) return null;
  const plan = isObj(rawPlan) ? rawPlan : {};
  return {
    framework: str(plan["framework"]),
    packageManager: str(plan["packageManager"]),
    routes: strList(plan["routes"]),
    apiEndpoints: strList(plan["apiEndpoints"]),
    markdown: markdown ?? str(plan["planMarkdown"]),
    spec: spec ?? str(plan["generatedSpec"]),
  };
}
