/**
 * Shared types between the dashboard HTTP server and the React UI.
 *
 * The server normalizes whatever the engine persists (run.json / report.json)
 * into these view models so the UI stays stable if the engine evolves.
 */

export const RUN_STATUSES = [
  "queued",
  "running",
  "passed",
  "failed",
  "error",
  "cancelled",
] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export const TERMINAL_STATUSES: readonly RunStatus[] = [
  "passed",
  "failed",
  "error",
  "cancelled",
];

export type RunType = "url" | "project";

export const SEVERITIES = ["critical", "serious", "moderate", "minor"] as const;
export type Severity = (typeof SEVERITIES)[number];

export type SeverityCounts = Record<Severity, number>;

export interface RunSummaryView {
  totalIssues: number;
  bySeverity: SeverityCounts;
  pages: number;
  passedPages: number;
  failedPages: number;
}

export interface RunListItem {
  id: string;
  type: RunType;
  target: string;
  status: RunStatus;
  lang: string;
  createdAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  durationMs: number | null;
  summary: RunSummaryView;
  error: string | null;
}

export interface IssueView {
  id: string;
  severity: Severity;
  category: string;
  page: string | null;
  viewport: string | null;
  message: string;
  evidence: string | null;
  suggestion: string | null;
  rule?: string | null;
  fingerprint?: string | null;
}

export interface PageView {
  url: string;
  status: number | null;
  ok: boolean;
  issueCount: number;
}

export interface ScreenshotView {
  page: string | null;
  viewport: "desktop" | "mobile" | "other";
  label: string;
  /** Artifact URL served by GET /api/runs/:id/artifacts/* */
  url: string;
}

export interface PlanView {
  framework: string | null;
  packageManager: string | null;
  routes: string[];
  apiEndpoints: string[];
  markdown: string | null;
  spec: string | null;
}

export interface RunDownloads {
  html: string | null;
  json: string | null;
  markdown: string | null;
  junit: string | null;
  sarif: string | null;
}

export interface RunDetailResponse {
  run: RunListItem;
  options: Record<string, unknown>;
  issues: IssueView[];
  pages: PageView[];
  screenshots: ScreenshotView[];
  plan: PlanView | null;
  downloads: RunDownloads;
  notes: string;
}

export interface RunListResponse {
  runs: RunListItem[];
}

export interface CreateRunRequest {
  type: RunType;
  target: string;
  options?: { maxPages?: number };
  lang?: string;
}

export interface CreateRunResponse {
  run: RunListItem;
}

export interface CleanRunsResponse {
  removed: number;
}

export interface SettingsView {
  language: string;
  retention: { keep: number; olderThanDays: number | null };
  dataDir: string;
}

export interface RunDiffSummary {
  baseTotal: number;
  headTotal: number;
  newCount: number;
  fixedCount: number;
  persistingCount: number;
}

export interface RunDiffResponse {
  baseRunId: string;
  headRunId: string;
  new: IssueView[];
  fixed: IssueView[];
  persisting: IssueView[];
  summary: RunDiffSummary;
}

export interface IssuePromptResponse {
  issueId: string;
  markdown: string;
}

export const ASSISTANT_PROVIDERS = [
  "openai",
  "anthropic",
  "gemini",
  "openrouter",
  "deepseek",
  "ollama",
  "lmstudio",
  "openai-compatible",
] as const;
export type AssistantProvider = (typeof ASSISTANT_PROVIDERS)[number];

export interface AssistantStatus {
  enabled: boolean;
  reason: string | null;
  provider: string;
  model: string;
  baseUrl: string;
  keySet: boolean;
  keyHint: string;
  keySource: string | null;
  source: string;
  readOnly: true;
  tools: string[];
  limits: {
    maxToolCalls: number;
    maxSessionTokens: number;
    [key: string]: number;
  };
}

export interface AssistantConfigPatch {
  enabled?: boolean;
  provider?: string;
  model?: string;
  baseUrl?: string;
  apiKey?: string;
  clearKey?: boolean;
  limits?: {
    maxToolCalls?: number;
    maxSessionTokens?: number;
  };
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AssistantToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
  ok: boolean;
  durationMs?: number;
  skipped?: boolean;
  error?: string;
}

export interface AssistantUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  llmCalls: number;
  estimated: boolean;
  sessionTokens: number;
}

export interface AssistantBudget {
  maxToolCalls: number;
  used: number;
  exhausted: boolean;
  maxSessionTokens: number;
  sessionTokens: number;
  sessionExhausted: boolean;
}

export interface AssistantChatRequest {
  messages: ChatMessage[];
  runId?: string;
  lang?: string;
  sessionId?: string;
}

export interface AssistantChatResponse {
  summary: Record<string, unknown> | null;
  reply: string;
  toolCalls: AssistantToolCall[];
  usage: AssistantUsage;
  budget: AssistantBudget;
  provider?: string;
  model?: string;
  lang?: string;
}

/** Server-Sent Event payloads on GET /api/runs/:id/events */
export type RunStreamEvent =
  | { type: "state"; run: RunListItem }
  | { type: "progress"; message: string; data?: Record<string, unknown> }
  | { type: "end"; run: RunListItem };

export function emptySeverityCounts(): SeverityCounts {
  return { critical: 0, serious: 0, moderate: 0, minor: 0 };
}

export function isTerminalStatus(status: RunStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}
