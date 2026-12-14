/**
 * Front Test — AI assistant tool registry.
 *
 * READ-ONLY BY DESIGN: every tool only reads compact report data from the Front
 * Test workspace. There are deliberately no file-write, shell, patch, code,
 * browser or run-starting tools — pass/fail stays deterministic and 0-token.
 */

import { isValidRunId } from './adapter.mjs';
import { diffIssues, issueFingerprint } from './fingerprint.mjs';

const SEVERITY_ORDER = ['critical', 'blocker', 'error', 'serious', 'high', 'major', 'warning', 'moderate', 'medium', 'minor', 'low', 'info'];
const severityRank = (s) => {
  const i = SEVERITY_ORDER.indexOf(String(s || '').toLowerCase());
  return i === -1 ? SEVERITY_ORDER.length : i;
};

/** Truncate a value to a short single string. */
export function clip(value, max) {
  if (value === undefined || value === null) return undefined;
  let s = typeof value === 'string' ? value : JSON.stringify(value);
  if (s === undefined) return undefined;
  // Never forward inline binary/screenshots/data URLs to the model.
  s = s.replace(/data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, '[binary omitted]');
  return s.length > max ? `${s.slice(0, max)}…[+${s.length - max} chars]` : s;
}

function pageLabel(page) {
  if (!page) return undefined;
  if (typeof page === 'string') return clip(page, 200);
  return clip(page.url || page.path || page.route || page.name, 200);
}

function issueId(issue, index) {
  return String(issue?.id ?? `issue-${index + 1}`);
}

/** Collect issues from a report (top-level `issues`, or nested in pages). */
export function extractIssues(report, run) {
  const src = report || run || {};
  if (Array.isArray(src.issues)) return src.issues;
  if (Array.isArray(run?.issues)) return run.issues;
  const out = [];
  for (const page of Array.isArray(src.pages) ? src.pages : []) {
    for (const issue of Array.isArray(page?.issues) ? page.issues : []) {
      out.push({ page: page.url, ...issue });
    }
  }
  return out;
}

function compactIssue(issue, index, detail = false) {
  const n = detail ? 1500 : 240;
  return {
    id: issueId(issue, index),
    severity: issue?.severity ? String(issue.severity) : undefined,
    category: issue?.category ? String(issue.category) : undefined,
    page: pageLabel(issue?.page),
    viewport: clip(typeof issue?.viewport === 'object' ? issue.viewport?.name || issue.viewport : issue?.viewport, 40),
    message: clip(issue?.message, n),
    evidence: clip(issue?.evidence, detail ? 1500 : 160),
    suggestion: clip(issue?.suggestion, n),
    fingerprint: detail ? issueFingerprint(issue) : undefined,
  };
}

function countBy(list, key) {
  const out = {};
  for (const item of list) {
    const k = String(item?.[key] ?? 'unknown').toLowerCase();
    out[k] = (out[k] || 0) + 1;
  }
  return out;
}

function runState(run) {
  return run?.status || run?.state || undefined;
}

function compactRun(run) {
  if (!run || typeof run !== 'object') return run;
  const summary = run.summary && typeof run.summary === 'object' ? run.summary : undefined;
  return {
    id: run.id ?? run.runId,
    type: run.type,
    target: clip(run.target ?? run.url ?? run.targetUrl, 200),
    state: runState(run),
    createdAt: run.createdAt ?? run.startedAt,
    finishedAt: run.finishedAt,
    durationMs: run.durationMs,
    ok: summary?.ok,
    totalIssues: summary?.totalIssues,
    issueCounts: summary?.bySeverity || summary?.counts || run.issueCounts,
  };
}

function argString(args, key) {
  const v = args?.[key];
  return typeof v === 'string' ? v.trim() : '';
}

function needRunId(args, ctx) {
  const runId = argString(args, 'runId') || ctx.runId || '';
  if (!runId) throw new ToolError('runId is required (call list_runs first).');
  if (!isValidRunId(runId)) throw new ToolError('Invalid runId.');
  return runId;
}

export class ToolError extends Error {}

async function loadRunReport(adapter, runId) {
  const { run, report } = await adapter.getReport(runId);
  if (!run) throw new ToolError(`Run not found: ${runId}`);
  return { run, report };
}

const TOOLS = [
  {
    name: 'list_runs',
    description: 'List recent Front Test runs (newest first) with id, type, target, state and issue counts.',
    parameters: {
      type: 'object',
      properties: { limit: { type: 'integer', description: 'Max runs to return (1-20, default 10).' } },
    },
    async run(args, { adapter }) {
      const limit = clampInt(args?.limit, 1, 20, 10);
      const runs = await adapter.listRuns({ limit });
      return { total: runs.length, runs: runs.slice(0, limit).map(compactRun) };
    },
  },
  {
    name: 'get_run_summary',
    description: 'Get the summary of one run: state, target, duration, pages checked, issue counts by severity and category.',
    parameters: {
      type: 'object',
      properties: { runId: { type: 'string', description: 'Run id from list_runs. Defaults to the run in focus.' } },
    },
    async run(args, ctx) {
      const runId = needRunId(args, ctx);
      const { run, report } = await loadRunReport(ctx.adapter, runId);
      const issues = extractIssues(report, run);
      const pages = Array.isArray(report?.pages) ? report.pages : [];
      return {
        ...compactRun(run),
        ok: report?.ok ?? run.ok,
        error: clip(run.error, 400),
        pagesChecked: pages.length || undefined,
        pages: pages.slice(0, 10).map((p) => ({
          url: pageLabel(p),
          status: p?.status ?? p?.httpStatus,
          ok: p?.ok,
          issues: Array.isArray(p?.issues) ? p.issues.length : undefined,
        })),
        issueTotal: issues.length,
        bySeverity: countBy(issues, 'severity'),
        byCategory: countBy(issues, 'category'),
        framework: run.summary?.framework ? clip(run.summary.framework, 80) : undefined,
      };
    },
  },
  {
    name: 'list_issues',
    description: 'List issues of a run, most severe first. Optional filters: severity, category. Returns compact entries.',
    parameters: {
      type: 'object',
      properties: {
        runId: { type: 'string', description: 'Run id. Defaults to the run in focus.' },
        severity: { type: 'string', description: 'Filter by severity (exact, case-insensitive).' },
        category: { type: 'string', description: 'Filter by category (exact, case-insensitive).' },
        limit: { type: 'integer', description: 'Max issues (1-50, default 20).' },
      },
    },
    async run(args, ctx) {
      const runId = needRunId(args, ctx);
      const { run, report } = await loadRunReport(ctx.adapter, runId);
      const sev = argString(args, 'severity').toLowerCase();
      const cat = argString(args, 'category').toLowerCase();
      const limit = clampInt(args?.limit, 1, 50, 20);
      const all = extractIssues(report, run).map((issue, i) => ({ issue, i }));
      const filtered = all
        .filter(({ issue }) => !sev || String(issue?.severity || '').toLowerCase() === sev)
        .filter(({ issue }) => !cat || String(issue?.category || '').toLowerCase() === cat)
        .sort((a, b) => severityRank(a.issue?.severity) - severityRank(b.issue?.severity) || a.i - b.i);
      return {
        runId,
        total: filtered.length,
        returned: Math.min(limit, filtered.length),
        issues: filtered.slice(0, limit).map(({ issue, i }) => compactIssue(issue, i)),
      };
    },
  },
  {
    name: 'get_issue',
    description: 'Get full details (message, evidence, suggestion) of a single issue.',
    parameters: {
      type: 'object',
      properties: {
        runId: { type: 'string', description: 'Run id. Defaults to the run in focus.' },
        issueId: { type: 'string', description: 'Issue id from list_issues.' },
      },
      required: ['issueId'],
    },
    async run(args, ctx) {
      const runId = needRunId(args, ctx);
      const wanted = argString(args, 'issueId') || String(args?.issueId ?? '');
      if (!wanted) throw new ToolError('issueId is required.');
      const { run, report } = await loadRunReport(ctx.adapter, runId);
      const issues = extractIssues(report, run);
      const index = issues.findIndex((issue, i) => issueId(issue, i) === wanted);
      if (index === -1) throw new ToolError(`Issue not found: ${wanted}`);
      return { runId, issue: compactIssue(issues[index], index, true) };
    },
  },
  {
    name: 'get_plan',
    description: 'Get the generated test plan (routes, forms, checks) for a run, truncated markdown.',
    parameters: {
      type: 'object',
      properties: { runId: { type: 'string', description: 'Run id. Defaults to the run in focus.' } },
    },
    async run(args, ctx) {
      const runId = needRunId(args, ctx);
      const { run, report } = await loadRunReport(ctx.adapter, runId);
      const inline = report?.plan ?? run.plan;
      let markdown = typeof inline === 'string' ? inline : typeof inline?.markdown === 'string' ? inline.markdown : '';
      if (!markdown) {
        for (const rel of ['plan.md', 'front-test.plan.md']) {
          markdown = (await ctx.adapter.readArtifactText(runId, rel)) || '';
          if (markdown) break;
        }
      }
      const structured = inline && typeof inline === 'object' ? inline : null;
      if (!markdown && !structured) return { runId, available: false, note: 'This run has no generated test plan.' };
      return {
        runId,
        available: true,
        framework: structured?.framework ? clip(structured.framework, 80) : undefined,
        routes: Array.isArray(structured?.routes) ? structured.routes.slice(0, 40).map((r) => clip(r?.path ?? r, 120)) : undefined,
        markdown: markdown ? clip(markdown, 4000) : undefined,
      };
    },
  },
  {
    name: 'diff_runs',
    description:
      'Compare two runs by stable issue fingerprint: which issues are new in head, fixed since base, or persisting. Use to answer "did it get better?"',
    parameters: {
      type: 'object',
      properties: {
        baseRunId: { type: 'string', description: 'Older run id (baseline).' },
        headRunId: { type: 'string', description: 'Newer run id. Defaults to the run in focus.' },
        limit: { type: 'integer', description: 'Max issues listed per bucket (1-30, default 10).' },
      },
      required: ['baseRunId'],
    },
    async run(args, ctx) {
      const baseRunId = argString(args, 'baseRunId');
      if (!baseRunId || !isValidRunId(baseRunId)) throw new ToolError('A valid baseRunId is required (call list_runs first).');
      const headRunId = needRunId({ runId: argString(args, 'headRunId') }, ctx);
      if (baseRunId === headRunId) throw new ToolError('baseRunId and headRunId must differ.');
      const limit = clampInt(args?.limit, 1, 30, 10);
      const base = await loadRunReport(ctx.adapter, baseRunId);
      const head = await loadRunReport(ctx.adapter, headRunId);
      const diff = diffIssues(extractIssues(base.report, base.run), extractIssues(head.report, head.run));
      const bucket = (list) => ({
        count: list.length,
        issues: list
          .slice()
          .sort((a, b) => severityRank(a.issue?.severity) - severityRank(b.issue?.severity))
          .slice(0, limit)
          .map(({ fingerprint, issue }) => ({ fingerprint, id: issue?.id, severity: issue?.severity, category: issue?.category, page: pageLabel(issue?.page), message: clip(issue?.message, 160) })),
      });
      return {
        base: compactRun(base.run),
        head: compactRun(head.run),
        new: bucket(diff.new),
        fixed: bucket(diff.fixed),
        persisting: bucket(diff.persisting),
      };
    },
  },
];

function clampInt(value, min, max, fallback) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

/** Names of tools that are allowed — anything matching these patterns would be a write tool. */
export const FORBIDDEN_TOOL_PATTERN =
  /(write|edit|patch|apply|fix|delete|remove|exec|shell|command|script|bash|fs_|file|commit|push|install|start|audit|browser|navigate|click|fetch_url)/i;

/** Frozen, provider-agnostic tool registry. */
export const TOOL_REGISTRY = Object.freeze(
  TOOLS.map((t) =>
    Object.freeze({ name: t.name, description: t.description, parameters: t.parameters, sideEffect: 'none', run: t.run }),
  ),
);

export const TOOL_NAMES = Object.freeze(TOOL_REGISTRY.map((t) => t.name));

/** Tool definitions without implementations (for providers / UI). */
export function toolDefinitions() {
  return TOOL_REGISTRY.map(({ name, description, parameters }) => ({ name, description, parameters }));
}

/**
 * Execute a tool by name. Never throws; returns a compact JSON string for the model.
 * @returns {Promise<{ ok: boolean, output: string, error?: string, data?: any }>}
 */
export async function executeTool(name, args, ctx) {
  const tool = TOOL_REGISTRY.find((t) => t.name === name);
  if (!tool) {
    const error = `Unknown tool "${String(name).slice(0, 64)}". Available: ${TOOL_NAMES.join(', ')}.`;
    return { ok: false, error, output: JSON.stringify({ error }) };
  }
  try {
    const data = await tool.run(args && typeof args === 'object' ? args : {}, ctx);
    return { ok: true, data, output: clip(JSON.stringify(data), ctx.maxToolOutputChars ?? 6000) };
  } catch (err) {
    const error = err instanceof ToolError ? err.message : `Tool failed: ${clip(err?.message || String(err), 300)}`;
    return { ok: false, error, output: JSON.stringify({ error }) };
  }
}
