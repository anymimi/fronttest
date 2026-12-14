/**
 * Thin, typed adapter over the Front Test core (`<front-test-root>/src/workspace.mjs`,
 * `src/engine.mjs`, `src/assistant/index.mjs`, `src/diff.mjs`, `src/reporters/evidence.mjs`).
 * The dashboard never touches the user's project directly: every read/write goes
 * through the workspace store under FRONT_TEST_HOME.
 */
import type { EventEmitter } from "node:events";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type {
  AssistantChatRequest,
  AssistantChatResponse,
  AssistantStatus,
  RunStatus,
  RunType,
} from "./types.js";

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
/** Root of the Front Test installation (where `src/engine.mjs` lives) — NOT a user project. */
export const FRONT_TEST_ROOT = path.resolve(CURRENT_DIR, "../../..");

export interface ArtifactEntry {
  path: string;
  size: number;
  contentType: string;
}

export interface RawRunSummary {
  ok?: boolean;
  totalIssues?: number;
  bySeverity?: Partial<Record<string, number>>;
  byCategory?: Record<string, number>;
  pagesTotal?: number;
  pagesPassed?: number;
  framework?: string;
  routes?: number | string[];
  [key: string]: unknown;
}

export interface RawRun {
  schemaVersion: number;
  id: string;
  type: RunType;
  target: string;
  options?: Record<string, unknown>;
  lang?: string;
  status: RunStatus;
  createdAt?: string | null;
  startedAt?: string | null;
  finishedAt?: string | null;
  durationMs?: number | null;
  summary?: RawRunSummary | null;
  error?: string | { message?: string } | null;
  artifacts?: ArtifactEntry[];
}

export interface WorkspaceConfig {
  schemaVersion?: number;
  lang?: string | null;
  retention?: { keep?: number; olderThanDays?: number | null };
  [key: string]: unknown;
}

export interface WorkspaceModule {
  getHome(): string;
  runDir(id: string): string;
  isValidRunId(id: string): boolean;
  createRun(opts: {
    type: RunType;
    target: string;
    options?: Record<string, unknown>;
    lang?: string;
  }): RawRun;
  getRun(id: string): RawRun | null;
  listRuns(opts?: { limit?: number; status?: string | string[]; type?: string }): RawRun[];
  transitionRun(id: string, next: RunStatus, patch?: Record<string, unknown>): RawRun;
  writeArtifact(
    id: string,
    relPath: string,
    data: string | Buffer | object,
  ): ArtifactEntry & { absPath: string };
  resolveArtifact(id: string, relPath: string): string;
  contentTypeFor(filePath: string): string;
  deleteRun(id: string): boolean;
  cleanRuns(opts?: {
    all?: boolean;
    olderThanDays?: number;
    keep?: number;
  }): { deleted: string[]; kept: number };
  readConfig(): WorkspaceConfig;
  writeConfig(patch: Record<string, unknown>): WorkspaceConfig;
}

export interface EngineEvent {
  runId: string;
  type: "state" | "progress" | "done";
  status?: RunStatus;
  phase?: string;
  message?: string;
  at?: string;
  run?: RawRun;
}

export interface StartedRun {
  runId: string;
  run: RawRun;
  done: Promise<RawRun>;
}

export interface EngineModule {
  startUrlAudit(
    url: string,
    opts?: { lang?: string; maxPages?: number; timeoutMs?: number; onEvent?: (e: EngineEvent) => void },
  ): StartedRun;
  startProjectScan(
    dir: string,
    opts?: { lang?: string; onEvent?: (e: EngineEvent) => void },
  ): StartedRun;
  cancelRun(id: string): boolean;
  activeRunIds(): string[];
  runEvents: EventEmitter;
}

export interface AssistantInstance {
  chat(req: AssistantChatRequest & { signal?: AbortSignal }): Promise<AssistantChatResponse>;
  status(): Promise<AssistantStatus>;
  summary(runId: string): Promise<Record<string, unknown> | null>;
  resetSession(sessionId?: string): void;
}

export interface AssistantModule {
  createAssistant(config?: Record<string, unknown>, deps?: Record<string, unknown>): AssistantInstance;
  getAssistantStatus(config?: Record<string, unknown>, deps?: Record<string, unknown>): Promise<AssistantStatus>;
  saveAssistantSettings(
    patch?: Record<string, unknown>,
    deps?: Record<string, unknown>,
  ): Promise<AssistantStatus>;
  setSessionApiKey(key: string): void;
  clearSessionApiKey(): void;
}

export interface RawDiffResult {
  new: unknown[];
  fixed: unknown[];
  persisting: unknown[];
  summary: {
    baseTotal: number;
    headTotal: number;
    newCount: number;
    fixedCount: number;
    persistingCount: number;
  };
}

export interface DiffModule {
  diffReports(base: unknown, head: unknown): RawDiffResult;
}

export interface EvidenceModule {
  formatIssueEvidenceBundle(
    issue: Record<string, unknown>,
    options?: {
      maxChars?: number;
      runId?: string | null;
      target?: string | null;
      includePromptInstruction?: boolean;
    },
  ): string;
}

export interface Core {
  workspace: WorkspaceModule;
  engine: EngineModule;
  assistant: AssistantModule;
  diff: DiffModule;
  evidence: EvidenceModule;
}

let corePromise: Promise<Core> | null = null;

/** Lazily import the core modules once (they read FRONT_TEST_HOME at call time). */
export function loadCore(root: string = FRONT_TEST_ROOT): Promise<Core> {
  if (!corePromise) {
    const workspaceUrl = pathToFileURL(path.join(root, "src", "workspace.mjs")).href;
    const engineUrl = pathToFileURL(path.join(root, "src", "engine.mjs")).href;
    const assistantUrl = pathToFileURL(path.join(root, "src", "assistant", "index.mjs")).href;
    const diffUrl = pathToFileURL(path.join(root, "src", "diff.mjs")).href;
    const evidenceUrl = pathToFileURL(path.join(root, "src", "reporters", "evidence.mjs")).href;
    corePromise = Promise.all([
      import(workspaceUrl),
      import(engineUrl),
      import(assistantUrl),
      import(diffUrl),
      import(evidenceUrl),
    ])
      .then(([workspace, engine, assistant, diff, evidence]) => ({
        workspace: workspace as WorkspaceModule,
        engine: engine as EngineModule,
        assistant: assistant as AssistantModule,
        diff: diff as DiffModule,
        evidence: evidence as EvidenceModule,
      }))
      .catch((err: unknown) => {
        corePromise = null;
        throw err;
      });
  }
  return corePromise;
}

export function errorCode(err: unknown): string | undefined {
  if (err && typeof err === "object" && "code" in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
