/**
 * Front Test dashboard HTTP server.
 *
 * Report-only: the server never writes into a user's project. All state lives
 * in the Front Test workspace (FRONT_TEST_HOME, default ~/.front-test) and is
 * managed by the core `workspace` / `engine` modules.
 *
 * Bound to 127.0.0.1 only.
 */
import fs from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  errorCode,
  errorMessage,
  loadCore,
  type AssistantInstance,
  type Core,
  type EngineEvent,
  type RawRun,
  type StartedRun,
} from "./core.js";
import {
  artifactUrl,
  collectScreenshots,
  normalizeIssues,
  normalizePages,
  normalizePlan,
  toListItem,
} from "./normalize.js";
import {
  RUN_STATUSES,
  isTerminalStatus,
  type CleanRunsResponse,
  type CreateRunResponse,
  type IssuePromptResponse,
  type RunDetailResponse,
  type RunDiffResponse,
  type RunListResponse,
  type RunStreamEvent,
  type SettingsView,
} from "./types.js";

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_STATIC_DIR = path.resolve(CURRENT_DIR, "../dist");
export const DASHBOARD_HOST = "127.0.0.1";

const MAX_BODY_BYTES = 256 * 1024;
const MAX_NOTES_CHARS = 20_000;
const SUPPORTED_LANGS = ["en", "zh-TW"] as const;
const SSE_POLL_MS = 1000;
const NOTES_FILE = "notes.md";
/** Core error codes thrown synchronously for bad user input when starting a run. */
const START_INPUT_ERRORS = new Set([
  "EINVALIDURL",
  "ENOTDIR",
  "ENOENT",
  "EINVALIDARG",
  "EINVALIDTARGET",
  "EINVALIDTYPE",
  "EINSIDETARGET",
]);

const createRunSchema = z.object({
  type: z.enum(["url", "project"]),
  target: z.string().trim().min(1).max(4096),
  options: z
    .object({ maxPages: z.number().int().min(1).max(50).optional() })
    .partial()
    .optional(),
  lang: z.enum(SUPPORTED_LANGS).optional(),
});

const cleanSchema = z
  .object({
    all: z.boolean().optional(),
    olderThanDays: z.number().int().min(0).max(36500).optional(),
    keep: z.number().int().min(0).max(100000).optional(),
  })
  .strict();

const settingsSchema = z
  .object({
    language: z.enum(SUPPORTED_LANGS).optional(),
    retention: z
      .object({
        keep: z.number().int().min(1).max(1000),
        olderThanDays: z.number().int().min(1).max(36500).nullable().optional(),
      })
      .optional(),
  })
  .strict();

const notesSchema = z.object({ notes: z.string().max(MAX_NOTES_CHARS) }).strict();

const assistantConfigSchema = z
  .object({
    enabled: z.boolean().optional(),
    provider: z.string().trim().max(64).optional(),
    model: z.string().trim().max(256).optional(),
    baseUrl: z.string().trim().max(2048).optional(),
    apiKey: z.string().max(4096).optional(),
    clearKey: z.boolean().optional(),
    limits: z
      .object({
        maxToolCalls: z.number().int().min(1).max(6).optional(),
        maxSessionTokens: z.number().int().min(1000).max(500_000).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

const assistantChatSchema = z
  .object({
    messages: z
      .array(
        z
          .object({
            role: z.enum(["user", "assistant"]),
            content: z.string().min(1).max(8000),
          })
          .strict(),
      )
      .min(1)
      .max(30),
    runId: z.string().trim().min(1).max(128).optional(),
    lang: z.enum(SUPPORTED_LANGS).optional(),
    sessionId: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

export interface DashboardServerOptions {
  /** Directory of the built UI (defaults to apps/dashboard/dist). */
  staticDir?: string;
  /** Base directory used to resolve *relative* project paths typed in the UI. Defaults to process.cwd(). */
  baseDir?: string;
  /** Override the core loader (tests). */
  loadCore?: () => Promise<Core>;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(body);
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
    size += buf.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, "Payload too large");
    chunks.push(buf);
  }
  if (size === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    throw new HttpError(400, "Invalid JSON body");
  }
}

function parseOrThrow<T>(schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const where = first?.path.join(".") || "body";
    throw new HttpError(400, `Invalid request: ${where}: ${first?.message ?? "invalid"}`, "EINVALID");
  }
  return parsed.data;
}

function isLoopbackHost(hostname: string): boolean {
  const h = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  return h === "127.0.0.1" || h === "localhost" || h === "::1";
}

/**
 * Basic protection against DNS rebinding and cross-site requests from web
 * pages: the Host must be loopback and, when present, so must the Origin.
 */
function checkRequestOrigin(req: IncomingMessage): void {
  const host = req.headers.host ?? "";
  const hostname = host.startsWith("[") ? host.slice(0, host.indexOf("]") + 1) : host.split(":")[0] ?? "";
  if (!isLoopbackHost(hostname)) throw new HttpError(403, "Forbidden host");
  const origin = req.headers.origin;
  if (origin && origin !== "null") {
    let originHost = "";
    try {
      originHost = new URL(origin).hostname;
    } catch {
      throw new HttpError(403, "Forbidden origin");
    }
    if (!isLoopbackHost(originHost)) throw new HttpError(403, "Forbidden origin");
  }
  const method = req.method ?? "GET";
  if (method === "POST" || method === "PUT") {
    const type = req.headers["content-type"] ?? "";
    if (!type.toLowerCase().startsWith("application/json")) {
      throw new HttpError(415, "Content-Type must be application/json");
    }
  }
}

function expandProjectPath(raw: string, baseDir: string): string {
  let trimmed = raw.trim();
  if (
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  trimmed = trimmed.replace(/\\ /g, " ");
  if (trimmed === "~" || trimmed.startsWith("~/")) {
    return path.join(os.homedir(), trimmed.slice(1));
  }
  return path.resolve(baseDir, trimmed);
}

function readTextIfExists(core: Core, runId: string, relPath: string): string | null {
  try {
    const abs = core.workspace.resolveArtifact(runId, relPath);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return null;
    return fs.readFileSync(abs, "utf8");
  } catch {
    return null;
  }
}

function hasArtifact(run: RawRun, relPath: string): boolean {
  return (run.artifacts ?? []).some((a) => a.path === relPath);
}

function readReportJson(core: Core, runId: string): Record<string, unknown> {
  const reportText = readTextIfExists(core, runId, "report.json");
  if (!reportText) return {};
  try {
    const parsed = JSON.parse(reportText) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // fall through
  }
  return {};
}

function buildRunDetail(core: Core, run: RawRun): RunDetailResponse {
  const report = readReportJson(core, run.id);
  const issues = normalizeIssues(report["issues"]);
  const pages = normalizePages(report["pages"], issues);
  const screenshots = collectScreenshots(run, report["pages"], core.workspace.runDir(run.id));
  const plan =
    run.type === "project"
      ? normalizePlan(
          report["plan"],
          readTextIfExists(core, run.id, "plan.md"),
          readTextIfExists(core, run.id, "generated.spec.ts"),
        )
      : null;

  return {
    run: toListItem(run),
    options: run.options ?? {},
    issues,
    pages,
    screenshots,
    plan,
    downloads: {
      html: hasArtifact(run, "report.html") ? artifactUrl(run.id, "report.html") : null,
      json: hasArtifact(run, "report.json") ? artifactUrl(run.id, "report.json") : null,
      markdown: hasArtifact(run, "report.md") ? artifactUrl(run.id, "report.md") : null,
      junit: hasArtifact(run, "report.junit.xml") ? artifactUrl(run.id, "report.junit.xml") : null,
      sarif: hasArtifact(run, "report.sarif.json") ? artifactUrl(run.id, "report.sarif.json") : null,
    },
    notes: readTextIfExists(core, run.id, NOTES_FILE) ?? "",
  };
}

function settingsView(core: Core): SettingsView {
  const cfg = core.workspace.readConfig();
  const lang = cfg.lang && (SUPPORTED_LANGS as readonly string[]).includes(cfg.lang) ? cfg.lang : "en";
  return {
    language: lang,
    retention: {
      keep: typeof cfg.retention?.keep === "number" ? cfg.retention.keep : 50,
      olderThanDays:
        typeof cfg.retention?.olderThanDays === "number" ? cfg.retention.olderThanDays : null,
    },
    dataDir: core.workspace.getHome(),
  };
}

function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const map: Record<string, string> = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
  };
  return map[ext] ?? "application/octet-stream";
}

function isPathInsideDir(target: string, root: string): boolean {
  const rel = path.relative(root, target);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

export function createDashboardServer(options: DashboardServerOptions = {}): http.Server {
  const staticDir = path.resolve(options.staticDir ?? DEFAULT_STATIC_DIR);
  const baseDir = path.resolve(options.baseDir ?? process.cwd());
  const getCore = options.loadCore ?? (() => loadCore());
  /** done-promises of runs started by this server process */
  const inflight = new Map<string, Promise<unknown>>();
  let assistantInstance: AssistantInstance | null = null;

  function getAssistant(core: Core): AssistantInstance {
    if (!assistantInstance) assistantInstance = core.assistant.createAssistant();
    return assistantInstance;
  }

  async function applyRetention(core: Core): Promise<void> {
    try {
      const { retention } = settingsView(core);
      core.workspace.cleanRuns({
        keep: retention.keep,
        ...(retention.olderThanDays ? { olderThanDays: retention.olderThanDays } : {}),
      });
    } catch {
      // Retention is best effort.
    }
  }

  async function cancelAndWait(core: Core, id: string): Promise<void> {
    const run = core.workspace.getRun(id);
    if (run && !isTerminalStatus(run.status)) {
      try {
        if (!core.engine.cancelRun(id)) core.workspace.transitionRun(id, "cancelled");
      } catch {
        // already terminal
      }
    }
    const pending = inflight.get(id);
    if (pending) {
      await Promise.race([
        pending.catch(() => undefined),
        new Promise((resolve) => setTimeout(resolve, 5000)),
      ]);
    }
  }

  function requireRun(core: Core, id: string): RawRun {
    if (!core.workspace.isValidRunId(id)) throw new HttpError(404, "Run not found", "ENORUN");
    const run = core.workspace.getRun(id);
    if (!run) throw new HttpError(404, "Run not found", "ENORUN");
    return run;
  }

  function startRun(
    core: Core,
    input: z.infer<typeof createRunSchema>,
    defaultLang: string,
  ): StartedRun {
    const lang = input.lang ?? defaultLang;
    try {
      if (input.type === "url") {
        return core.engine.startUrlAudit(input.target, {
          lang,
          maxPages: input.options?.maxPages ?? 3,
        });
      }
      const dir = expandProjectPath(input.target, baseDir);
      return core.engine.startProjectScan(dir, { lang });
    } catch (err) {
      const code = errorCode(err);
      if (code && START_INPUT_ERRORS.has(code)) {
        throw new HttpError(400, errorMessage(err), code);
      }
      throw err;
    }
  }

  async function handleEvents(
    core: Core,
    req: IncomingMessage,
    res: ServerResponse,
    id: string,
  ): Promise<void> {
    const initial = requireRun(core, id);
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    let closed = false;
    let lastStatus = initial.status;
    const send = (event: RunStreamEvent) => {
      if (!closed) res.write(`data: ${JSON.stringify(event)}\n\n`);
    };
    const finish = (run: RawRun) => {
      if (closed) return;
      send({ type: "end", run: toListItem(run) });
      cleanup();
      res.end();
    };
    const onEngineEvent = (event: EngineEvent) => {
      if (event.runId !== id || closed) return;
      if (event.type === "progress") {
        send({
          type: "progress",
          message: event.message ?? event.phase ?? "",
          ...(event.phase ? { data: { phase: event.phase } } : {}),
        });
        return;
      }
      const current = event.run ?? core.workspace.getRun(id);
      if (!current) return;
      lastStatus = current.status;
      if (isTerminalStatus(current.status)) finish(current);
      else send({ type: "state", run: toListItem(current) });
    };
    // Poll as a fallback (runs started by the CLI or another process).
    const timer = setInterval(() => {
      const current = core.workspace.getRun(id);
      if (!current) {
        cleanup();
        res.end();
        return;
      }
      if (current.status !== lastStatus) {
        lastStatus = current.status;
        if (isTerminalStatus(current.status)) finish(current);
        else send({ type: "state", run: toListItem(current) });
      } else {
        res.write(": keep-alive\n\n");
      }
    }, SSE_POLL_MS);
    function cleanup() {
      closed = true;
      clearInterval(timer);
      core.engine.runEvents.off("event", onEngineEvent);
    }
    core.engine.runEvents.on("event", onEngineEvent);
    req.on("close", cleanup);

    send({ type: "state", run: toListItem(initial) });
    if (isTerminalStatus(initial.status)) finish(initial);
  }

  async function handleApi(
    req: IncomingMessage,
    res: ServerResponse,
    method: string,
    pathname: string,
    url: URL,
  ): Promise<void> {
    if (method === "GET" && pathname === "/api/health") {
      sendJson(res, 200, { ok: true });
      return;
    }

    const core = await getCore().catch((err: unknown) => {
      throw new HttpError(503, `Front Test core unavailable: ${errorMessage(err)}`, "ECORE");
    });

    // /api/runs
    if (pathname === "/api/runs") {
      if (method === "GET") {
        const status = url.searchParams.get("status");
        const type = url.searchParams.get("type");
        const limitRaw = Number.parseInt(url.searchParams.get("limit") ?? "", 10);
        const runs = core.workspace.listRuns({
          ...(Number.isFinite(limitRaw) && limitRaw > 0 ? { limit: limitRaw } : {}),
          ...(status && (RUN_STATUSES as readonly string[]).includes(status) ? { status } : {}),
          ...(type === "url" || type === "project" ? { type } : {}),
        });
        const payload: RunListResponse = { runs: runs.map(toListItem) };
        sendJson(res, 200, payload);
        return;
      }
      if (method === "POST") {
        const input = parseOrThrow(createRunSchema, await readJsonBody(req));
        const started = startRun(core, input, settingsView(core).language);
        const done = started.done
          .catch(() => undefined)
          .then(() => applyRetention(core))
          .finally(() => inflight.delete(started.runId));
        inflight.set(started.runId, done);
        const payload: CreateRunResponse = {
          run: toListItem(core.workspace.getRun(started.runId) ?? started.run),
        };
        sendJson(res, 202, payload);
        return;
      }
      throw new HttpError(405, "Method not allowed");
    }

    if (pathname === "/api/runs/clean") {
      if (method !== "POST") throw new HttpError(405, "Method not allowed");
      const input = parseOrThrow(cleanSchema, await readJsonBody(req));
      if (input.all) {
        for (const run of core.workspace.listRuns()) {
          if (!isTerminalStatus(run.status)) await cancelAndWait(core, run.id);
        }
      }
      const result = core.workspace.cleanRuns(input);
      const payload: CleanRunsResponse = { removed: result.deleted.length };
      sendJson(res, 200, payload);
      return;
    }

    const runMatch = /^\/api\/runs\/([^/]+)(?:\/(.*))?$/.exec(pathname);
    if (runMatch) {
      const id = decodeURIComponent(runMatch[1] ?? "");
      const rest = runMatch[2];

      if (rest === undefined) {
        if (method === "GET") {
          sendJson(res, 200, buildRunDetail(core, requireRun(core, id)));
          return;
        }
        if (method === "DELETE") {
          requireRun(core, id);
          await cancelAndWait(core, id);
          core.workspace.deleteRun(id);
          sendJson(res, 200, { ok: true });
          return;
        }
        throw new HttpError(405, "Method not allowed");
      }

      if (rest === "events") {
        if (method !== "GET") throw new HttpError(405, "Method not allowed");
        await handleEvents(core, req, res, id);
        return;
      }

      if (rest === "notes") {
        const run = requireRun(core, id);
        if (method === "GET") {
          sendJson(res, 200, { notes: readTextIfExists(core, run.id, NOTES_FILE) ?? "" });
          return;
        }
        if (method === "POST") {
          const { notes } = parseOrThrow(notesSchema, await readJsonBody(req));
          // Saved inside the run directory only — never in the user's project.
          core.workspace.writeArtifact(run.id, NOTES_FILE, notes);
          sendJson(res, 200, { ok: true, notes });
          return;
        }
        throw new HttpError(405, "Method not allowed");
      }

      if (rest === "diff") {
        if (method !== "GET") throw new HttpError(405, "Method not allowed");
        const against = (url.searchParams.get("against") ?? "").trim();
        if (!against) throw new HttpError(400, "Query parameter `against` is required", "EINVALID");
        const headRun = requireRun(core, id);
        const baseRun = requireRun(core, against);
        const diff = core.diff.diffReports(
          readReportJson(core, baseRun.id),
          readReportJson(core, headRun.id),
        );
        const payload: RunDiffResponse = {
          baseRunId: baseRun.id,
          headRunId: headRun.id,
          new: normalizeIssues(diff.new),
          fixed: normalizeIssues(diff.fixed),
          persisting: normalizeIssues(diff.persisting),
          summary: diff.summary,
        };
        sendJson(res, 200, payload);
        return;
      }

      const issuePromptMatch = /^issues\/([^/]+)\/prompt$/.exec(rest);
      if (issuePromptMatch) {
        if (method !== "GET") throw new HttpError(405, "Method not allowed");
        const run = requireRun(core, id);
        let issueId: string;
        try {
          issueId = decodeURIComponent(issuePromptMatch[1] ?? "");
        } catch {
          throw new HttpError(400, "Malformed issue id");
        }
        const report = readReportJson(core, run.id);
        const rawIssues = Array.isArray(report["issues"]) ? report["issues"] : [];
        const match = rawIssues.find(
          (item): item is Record<string, unknown> =>
            item !== null &&
            typeof item === "object" &&
            !Array.isArray(item) &&
            ((item as Record<string, unknown>)["id"] === issueId ||
              (item as Record<string, unknown>)["fingerprint"] === issueId),
        );
        if (!match) throw new HttpError(404, "Issue not found", "ENOISSUE");
        const markdown = core.evidence.formatIssueEvidenceBundle(match, {
          runId: run.id,
          target: run.target,
        });
        const payload: IssuePromptResponse = {
          issueId: typeof match["id"] === "string" ? match["id"] : issueId,
          markdown,
        };
        sendJson(res, 200, payload);
        return;
      }

      if (rest.startsWith("artifacts/")) {
        if (method !== "GET" && method !== "HEAD") throw new HttpError(405, "Method not allowed");
        const run = requireRun(core, id);
        let relPath: string;
        try {
          relPath = rest
            .slice("artifacts/".length)
            .split("/")
            .map((segment) => decodeURIComponent(segment))
            .join("/");
        } catch {
          throw new HttpError(400, "Malformed artifact path");
        }
        let absPath: string;
        try {
          absPath = core.workspace.resolveArtifact(run.id, relPath);
        } catch (err) {
          if (errorCode(err) === "EPATHTRAVERSAL") throw new HttpError(403, "Forbidden", "EPATHTRAVERSAL");
          throw err;
        }
        if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) {
          throw new HttpError(404, "Artifact not found");
        }
        const stat = fs.statSync(absPath);
        const rawContentType = core.workspace.contentTypeFor(absPath);
        const contentType =
          rawContentType === "application/octet-stream" && path.extname(absPath).toLowerCase() === ".xml"
            ? "application/xml; charset=utf-8"
            : rawContentType;
        res.writeHead(200, {
          "Content-Type": contentType,
          "Content-Length": stat.size,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        });
        if (method === "HEAD") {
          res.end();
          return;
        }
        fs.createReadStream(absPath).pipe(res);
        return;
      }

      throw new HttpError(404, `API route not found: ${method} ${pathname}`);
    }

    if (pathname === "/api/assistant/status") {
      if (method !== "GET") throw new HttpError(405, "Method not allowed");
      const status = await core.assistant.getAssistantStatus();
      sendJson(res, 200, status);
      return;
    }

    if (pathname === "/api/assistant/config") {
      if (method !== "PUT") throw new HttpError(405, "Method not allowed");
      const input = parseOrThrow(assistantConfigSchema, await readJsonBody(req));
      if (input.clearKey === true || input.apiKey === "") {
        core.assistant.clearSessionApiKey();
      } else if (typeof input.apiKey === "string") {
        // Memory-only: never written to disk.
        core.assistant.setSessionApiKey(input.apiKey);
      }
      const patch: Record<string, unknown> = {};
      if (input.enabled !== undefined) patch["enabled"] = input.enabled;
      if (input.provider !== undefined) patch["provider"] = input.provider;
      if (input.model !== undefined) patch["model"] = input.model;
      if (input.baseUrl !== undefined) patch["baseUrl"] = input.baseUrl;
      if (input.limits !== undefined) patch["limits"] = input.limits;
      try {
        const status = await core.assistant.saveAssistantSettings(patch);
        sendJson(res, 200, status);
      } catch (err) {
        if (errorCode(err) === "EINVALID") throw new HttpError(400, errorMessage(err), "EINVALID");
        throw err;
      }
      return;
    }

    if (pathname === "/api/assistant/chat") {
      if (method !== "POST") throw new HttpError(405, "Method not allowed");
      const input = parseOrThrow(assistantChatSchema, await readJsonBody(req));
      const controller = new AbortController();
      req.on("close", () => controller.abort());
      try {
        const result = await getAssistant(core).chat({
          messages: input.messages,
          runId: input.runId,
          lang: input.lang ?? settingsView(core).language,
          sessionId: input.sessionId,
          signal: controller.signal,
        });
        sendJson(res, 200, result);
      } catch (err) {
        const code = errorCode(err);
        if (code === "EDISABLED" || code === "EINVALID") {
          throw new HttpError(400, errorMessage(err), code);
        }
        if (code === "ESESSIONBUDGET" || code === "ERATELIMIT") {
          throw new HttpError(429, errorMessage(err), code);
        }
        if (code === "EAUTH") {
          throw new HttpError(401, errorMessage(err), code);
        }
        if (code === "ETIMEOUT" || code === "ENETWORK" || code === "EPROVIDER") {
          throw new HttpError(502, errorMessage(err), code);
        }
        throw err;
      }
      return;
    }

    if (pathname === "/api/settings") {
      if (method === "GET") {
        sendJson(res, 200, settingsView(core));
        return;
      }
      if (method === "PUT") {
        const input = parseOrThrow(settingsSchema, await readJsonBody(req));
        const patch: Record<string, unknown> = {};
        if (input.language) patch["lang"] = input.language;
        if (input.retention) {
          patch["retention"] = {
            keep: input.retention.keep,
            olderThanDays: input.retention.olderThanDays ?? null,
          };
        }
        core.workspace.writeConfig(patch);
        sendJson(res, 200, settingsView(core));
        return;
      }
      throw new HttpError(405, "Method not allowed");
    }

    throw new HttpError(404, `API route not found: ${method} ${pathname}`);
  }

  function serveStatic(res: ServerResponse, pathname: string): void {
    if (fs.existsSync(staticDir)) {
      let requested: string;
      try {
        requested = pathname === "/" ? "index.html" : decodeURIComponent(pathname).replace(/^\/+/, "");
      } catch {
        requested = "index.html";
      }
      const candidate = path.resolve(staticDir, requested);
      const target =
        isPathInsideDir(candidate, staticDir) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()
          ? candidate
          : path.join(staticDir, "index.html");
      if (fs.existsSync(target)) {
        const content = fs.readFileSync(target);
        res.writeHead(200, {
          "Content-Type": getMimeType(target),
          "Content-Length": content.length,
          "X-Content-Type-Options": "nosniff",
        });
        res.end(content);
        return;
      }
    }
    sendJson(res, 404, {
      error: "Not found (build the dashboard UI with `pnpm --filter @front-test/dashboard build`)",
    });
  }

  return http.createServer((req, res) => {
    const method = req.method ?? "GET";
    let url: URL;
    try {
      url = new URL(req.url ?? "/", `http://${DASHBOARD_HOST}`);
    } catch {
      sendJson(res, 400, { error: "Bad request" });
      return;
    }
    const pathname = url.pathname;
    const rawPath = (req.url ?? "/").split("?")[0] ?? "/";

    void (async () => {
      try {
        checkRequestOrigin(req);
        const rawArtifactMatch = /^\/api\/runs\/([^/]+)\/artifacts\/(.+)$/.exec(rawPath);
        if (rawArtifactMatch && !pathname.startsWith(`/api/runs/${rawArtifactMatch[1]}/artifacts/`)) {
          throw new HttpError(403, "Forbidden", "EPATHTRAVERSAL");
        }
        if (pathname.startsWith("/api/")) {
          await handleApi(req, res, method, pathname, url);
          return;
        }
        if (method !== "GET" && method !== "HEAD") throw new HttpError(405, "Method not allowed");
        serveStatic(res, pathname);
      } catch (err) {
        if (res.headersSent) {
          res.end();
          return;
        }
        if (err instanceof HttpError) {
          sendJson(res, err.status, { error: err.message, ...(err.code ? { code: err.code } : {}) });
          return;
        }
        const code = errorCode(err);
        if (code === "ENORUN") {
          sendJson(res, 404, { error: "Run not found", code });
          return;
        }
        if (code === "EILLEGALTRANSITION" || code === "EINVALIDARG") {
          sendJson(res, 409, { error: errorMessage(err), code });
          return;
        }
        sendJson(res, 500, { error: errorMessage(err) });
      }
    })();
  });
}

export async function startDashboardServer(
  options: DashboardServerOptions & { port?: number } = {},
): Promise<{ server: http.Server; url: string; port: number }> {
  const port = options.port ?? 4180;
  const server = createDashboardServer(options);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    // Loopback only — never expose the dashboard on the network.
    server.listen(port, DASHBOARD_HOST, () => {
      server.off("error", reject);
      resolve();
    });
  });
  const address = server.address();
  const actualPort = typeof address === "object" && address !== null ? address.port : port;
  return { server, port: actualPort, url: `http://${DASHBOARD_HOST}:${actualPort}` };
}
