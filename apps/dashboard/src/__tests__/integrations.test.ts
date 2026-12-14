import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadCore } from "../core.js";
import { startDashboardServer } from "../server.js";
import type {
  AssistantChatResponse,
  AssistantStatus,
  IssuePromptResponse,
  RunDetailResponse,
  RunDiffResponse,
} from "../types.js";

describe("@front-test/dashboard Round 2 integrations (assistant, diff, prompt)", () => {
  const previousHome = process.env.FRONT_TEST_HOME;
  const previousEnvKey = process.env.FRONT_TEST_LLM_API_KEY;
  const previousEnvProvider = process.env.FRONT_TEST_LLM_PROVIDER;
  let home: string;
  let server: http.Server;
  let baseUrl: string;
  let fakeLlm: http.Server;
  let fakeLlmUrl: string;
  let fakeLlmCalls = 0;

  async function sendJson(pathname: string, body: unknown, method: "POST" | "PUT" = "POST") {
    return fetch(`${baseUrl}${pathname}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  async function seedRun(
    idSuffix: string,
    issues: Array<Record<string, unknown>>,
    extraArtifacts?: Record<string, string>,
  ): Promise<string> {
    const core = await loadCore();
    const run = core.workspace.createRun({
      type: "url",
      target: `http://127.0.0.1:9999/${idSuffix}`,
      lang: "en",
    });
    core.workspace.transitionRun(run.id, "running");
    core.workspace.writeArtifact(run.id, "report.json", {
      schemaVersion: 1,
      run: { id: run.id, type: "url", target: run.target },
      status: issues.length > 0 ? "failed" : "passed",
      summary: {
        ok: issues.length === 0,
        totalIssues: issues.length,
        bySeverity: {
          critical: issues.filter((i) => i["severity"] === "critical").length,
          serious: issues.filter((i) => i["severity"] === "serious").length,
          moderate: issues.filter((i) => i["severity"] === "moderate").length,
          minor: issues.filter((i) => i["severity"] === "minor").length,
        },
        pagesTotal: 1,
        pagesPassed: issues.length === 0 ? 1 : 0,
      },
      issues,
      pages: [{ url: run.target, status: 200, ok: issues.length === 0 }],
    });
    if (extraArtifacts) {
      for (const [rel, content] of Object.entries(extraArtifacts)) {
        core.workspace.writeArtifact(run.id, rel, content);
      }
    }
    core.workspace.transitionRun(run.id, issues.length > 0 ? "failed" : "passed", {
      summary: { ok: issues.length === 0, totalIssues: issues.length, pagesTotal: 1, pagesPassed: 1 },
    });
    return run.id;
  }

  beforeAll(async () => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), "front-test-r2-"));
    process.env.FRONT_TEST_HOME = home;
    delete process.env.FRONT_TEST_LLM_API_KEY;
    delete process.env.FRONT_TEST_LLM_PROVIDER;

    // Minimal OpenAI-compatible fake LLM server exercising a read-only tool call round trip.
    fakeLlm = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        fakeLlmCalls += 1;
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
          messages: Array<{ role: string; content?: string }>;
        };
        const hasToolResult = body.messages.some((m) => m.role === "tool");
        res.writeHead(200, { "Content-Type": "application/json" });
        if (!hasToolResult) {
          res.end(
            JSON.stringify({
              id: "chatcmpl-1",
              choices: [
                {
                  message: {
                    role: "assistant",
                    content: null,
                    tool_calls: [
                      {
                        id: "call_1",
                        type: "function",
                        function: { name: "list_runs", arguments: JSON.stringify({ limit: 5 }) },
                      },
                    ],
                  },
                },
              ],
              usage: { prompt_tokens: 40, completion_tokens: 15, total_tokens: 55 },
            }),
          );
          return;
        }
        res.end(
          JSON.stringify({
            id: "chatcmpl-2",
            choices: [
              {
                message: {
                  role: "assistant",
                  content: "Found 1 critical issue in this run. Suggestion: fix the broken endpoint.",
                },
              },
            ],
            usage: { prompt_tokens: 80, completion_tokens: 25, total_tokens: 105 },
          }),
        );
      });
    });
    await new Promise<void>((resolve) => fakeLlm.listen(0, "127.0.0.1", resolve));
    const addr = fakeLlm.address();
    fakeLlmUrl = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}/v1`;

    const started = await startDashboardServer({ port: 0, staticDir: path.join(home, "no-ui") });
    server = started.server;
    baseUrl = started.url;
  });

  afterAll(async () => {
    const core = await loadCore();
    core.assistant.clearSessionApiKey();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await new Promise<void>((resolve) => fakeLlm.close(() => resolve()));
    fs.rmSync(home, { recursive: true, force: true });
    if (previousHome === undefined) delete process.env.FRONT_TEST_HOME;
    else process.env.FRONT_TEST_HOME = previousHome;
    if (previousEnvKey !== undefined) process.env.FRONT_TEST_LLM_API_KEY = previousEnvKey;
    if (previousEnvProvider !== undefined) process.env.FRONT_TEST_LLM_PROVIDER = previousEnvProvider;
  });

  it("GET /api/assistant/status starts disabled and chat returns 400 when disabled", async () => {
    const statusRes = await fetch(`${baseUrl}/api/assistant/status`);
    expect(statusRes.status).toBe(200);
    const status = (await statusRes.json()) as AssistantStatus;
    expect(status.enabled).toBe(false);
    expect(status.readOnly).toBe(true);
    expect(status.keySet).toBe(false);

    const chatRes = await sendJson("/api/assistant/chat", {
      messages: [{ role: "user", content: "Summarize the latest run" }],
    });
    expect(chatRes.status).toBe(400);
  });

  it("PUT /api/assistant/config persists non-secret settings and keeps apiKey in memory only", async () => {
    const secretKey = "sk-memory-only-super-secret-9876";
    const putRes = await sendJson(
      "/api/assistant/config",
      {
        enabled: true,
        provider: "openai",
        model: "gpt-4o-mini",
        baseUrl: fakeLlmUrl,
        apiKey: secretKey,
      },
      "PUT",
    );
    expect(putRes.status).toBe(200);
    const bodyText = await putRes.text();
    expect(bodyText).not.toContain(secretKey);
    const status = JSON.parse(bodyText) as AssistantStatus;
    expect(status.enabled).toBe(true);
    expect(status.provider).toBe("openai");
    expect(status.keySet).toBe(true);
    expect(status.keyHint).toBe("sk-…9876");
    expect(status.keySource).toBe("memory");

    // Verify config.json on disk NEVER contains the API key.
    const cfgRaw = fs.readFileSync(path.join(home, "config.json"), "utf8");
    expect(cfgRaw).not.toContain(secretKey);
    expect(cfgRaw).not.toContain("9876");
    const cfg = JSON.parse(cfgRaw) as { llm?: Record<string, unknown> };
    expect(cfg.llm?.["provider"]).toBe("openai");
    expect(cfg.llm?.["apiKey"]).toBeUndefined();

    // Unknown provider returns 400.
    const bad = await sendJson("/api/assistant/config", { provider: "not-a-real-provider" }, "PUT");
    expect(bad.status).toBe(400);
  });

  it("POST /api/assistant/chat executes read-only tool call round trip and returns summary, usage, budget", async () => {
    const runId = await seedRun("chat-target", [
      {
        id: "iss-1",
        severity: "critical",
        category: "http",
        page: "http://127.0.0.1:9999/chat-target",
        viewport: "desktop",
        message: "HTTP 500 on /api/data",
        evidence: "status=500",
        suggestion: "Check backend logs.",
      },
    ]);

    fakeLlmCalls = 0;
    const chatRes = await sendJson("/api/assistant/chat", {
      runId,
      lang: "en",
      sessionId: "test-session",
      messages: [{ role: "user", content: "What failed?" }],
    });
    expect(chatRes.status).toBe(200);
    const data = (await chatRes.json()) as AssistantChatResponse;
    expect(fakeLlmCalls).toBe(2);
    expect(data.reply).toContain("critical issue");
    expect(data.summary).not.toBeNull();
    expect(data.toolCalls).toHaveLength(1);
    expect(data.toolCalls[0]!.name).toBe("list_runs");
    expect(data.toolCalls[0]!.ok).toBe(true);
    expect(data.usage.totalTokens).toBe(160);
    expect(data.usage.llmCalls).toBe(2);
    expect(data.budget.used).toBe(1);
    expect(data.budget.maxToolCalls).toBeLessThanOrEqual(6);

    // Clearing the key removes it from memory and disables OpenAI.
    const clearRes = await sendJson("/api/assistant/config", { clearKey: true }, "PUT");
    expect(clearRes.status).toBe(200);
    const cleared = (await clearRes.json()) as AssistantStatus;
    expect(cleared.keySet).toBe(false);
    expect(cleared.enabled).toBe(false);
  });

  it("GET /api/runs/:id/diff compares base and head runs by fingerprint", async () => {
    const baseId = await seedRun("diff-site", [
      {
        id: "b1",
        severity: "serious",
        category: "console",
        page: "http://127.0.0.1:9999/diff-site",
        viewport: "desktop",
        message: "TypeError: foo is undefined",
      },
      {
        id: "b2",
        severity: "moderate",
        category: "seo",
        page: "http://127.0.0.1:9999/diff-site",
        viewport: null,
        message: "Missing meta description",
      },
    ]);
    const headId = await seedRun("diff-site", [
      {
        id: "h1",
        severity: "serious",
        category: "console",
        page: "http://127.0.0.1:9999/diff-site",
        viewport: "desktop",
        message: "TypeError: foo is undefined",
      },
      {
        id: "h2",
        severity: "critical",
        category: "broken-link",
        page: "http://127.0.0.1:9999/diff-site",
        viewport: null,
        message: "Broken link 404 /missing",
      },
    ]);

    const res = await fetch(`${baseUrl}/api/runs/${headId}/diff?against=${baseId}`);
    expect(res.status).toBe(200);
    const diff = (await res.json()) as RunDiffResponse;
    expect(diff.baseRunId).toBe(baseId);
    expect(diff.headRunId).toBe(headId);
    expect(diff.summary).toEqual({
      baseTotal: 2,
      headTotal: 2,
      newCount: 1,
      fixedCount: 1,
      persistingCount: 1,
    });
    expect(diff.new[0]!.category).toBe("broken-link");
    expect(diff.fixed[0]!.category).toBe("seo");
    expect(diff.persisting[0]!.category).toBe("console");

    expect((await fetch(`${baseUrl}/api/runs/${headId}/diff`)).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/runs/${headId}/diff?against=missing-run`)).status).toBe(404);
  });

  it("GET /api/runs/:id/issues/:issueId/prompt returns redacted Markdown evidence bundle and run exposes junit/sarif downloads", async () => {
    const runId = await seedRun(
      "prompt-site",
      [
        {
          id: "iss-prompt-1",
          severity: "serious",
          category: "network",
          page: "http://127.0.0.1:9999/prompt-site?token=secret123",
          viewport: "desktop",
          message: "Failed API request",
          evidence: "Authorization: Bearer super_secret_token_value",
          suggestion: "Return 200 or handle error state.",
        },
      ],
      {
        "report.junit.xml": '<?xml version="1.0"?><testsuites/>',
        "report.sarif.json": JSON.stringify({ version: "2.1.0", runs: [] }),
      },
    );

    const promptRes = await fetch(`${baseUrl}/api/runs/${runId}/issues/iss-prompt-1/prompt`);
    expect(promptRes.status).toBe(200);
    const data = (await promptRes.json()) as IssuePromptResponse;
    expect(data.issueId).toBe("iss-prompt-1");
    expect(data.markdown).toContain("iss-prompt-1");
    expect(data.markdown).toContain("Failed API request");
    expect(data.markdown).not.toContain("super_secret_token_value");
    expect(data.markdown).not.toContain("secret123");
    expect(data.markdown).toContain("[REDACTED]");

    expect((await fetch(`${baseUrl}/api/runs/${runId}/issues/unknown-id/prompt`)).status).toBe(404);

    // Check junit & sarif download URLs in run detail and verify serving.
    const detail = (await (await fetch(`${baseUrl}/api/runs/${runId}`)).json()) as RunDetailResponse;
    expect(detail.downloads.junit).not.toBeNull();
    expect(detail.downloads.sarif).not.toBeNull();

    const junitRes = await fetch(`${baseUrl}${detail.downloads.junit}`);
    expect(junitRes.status).toBe(200);
    expect(junitRes.headers.get("content-type")).toContain("xml");

    const sarifRes = await fetch(`${baseUrl}${detail.downloads.sarif}`);
    expect(sarifRes.status).toBe(200);
    expect(sarifRes.headers.get("content-type")).toContain("json");
  });
});
