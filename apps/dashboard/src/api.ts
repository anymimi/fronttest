import type {
  AssistantChatRequest,
  AssistantChatResponse,
  AssistantConfigPatch,
  AssistantStatus,
  CleanRunsResponse,
  CreateRunRequest,
  CreateRunResponse,
  IssuePromptResponse,
  RunDetailResponse,
  RunDiffResponse,
  RunListResponse,
  SettingsView,
} from "./types";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
    throw new ApiError(body.error ?? `HTTP ${res.status}`, res.status, body.code);
  }
  return (await res.json()) as T;
}

export const api = {
  listRuns: () => request<RunListResponse>("/api/runs"),
  getRun: (id: string) => request<RunDetailResponse>(`/api/runs/${encodeURIComponent(id)}`),
  createRun: (body: CreateRunRequest) =>
    request<CreateRunResponse>("/api/runs", { method: "POST", body: JSON.stringify(body) }),
  deleteRun: (id: string) =>
    request<{ ok: true }>(`/api/runs/${encodeURIComponent(id)}`, { method: "DELETE" }),
  cleanRuns: (body: { all?: boolean } = { all: true }) =>
    request<CleanRunsResponse>("/api/runs/clean", { method: "POST", body: JSON.stringify(body) }),
  saveNotes: (id: string, notes: string) =>
    request<{ ok: true; notes: string }>(`/api/runs/${encodeURIComponent(id)}/notes`, {
      method: "POST",
      body: JSON.stringify({ notes }),
    }),
  getRunDiff: (headRunId: string, baseRunId: string) =>
    request<RunDiffResponse>(
      `/api/runs/${encodeURIComponent(headRunId)}/diff?against=${encodeURIComponent(baseRunId)}`,
    ),
  getIssuePrompt: (runId: string, issueId: string) =>
    request<IssuePromptResponse>(
      `/api/runs/${encodeURIComponent(runId)}/issues/${encodeURIComponent(issueId)}/prompt`,
    ),
  getSettings: () => request<SettingsView>("/api/settings"),
  saveSettings: (body: Partial<Pick<SettingsView, "language" | "retention">>) =>
    request<SettingsView>("/api/settings", { method: "PUT", body: JSON.stringify(body) }),
  getAssistantStatus: () => request<AssistantStatus>("/api/assistant/status"),
  saveAssistantConfig: (patch: AssistantConfigPatch) =>
    request<AssistantStatus>("/api/assistant/config", { method: "PUT", body: JSON.stringify(patch) }),
  chatAssistant: (body: AssistantChatRequest) =>
    request<AssistantChatResponse>("/api/assistant/chat", { method: "POST", body: JSON.stringify(body) }),
  runEventsUrl: (id: string) => `/api/runs/${encodeURIComponent(id)}/events`,
};
