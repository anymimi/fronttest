import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startDashboardServer } from "../server.js";
import type {
  CreateRunResponse,
  RunDetailResponse,
  RunListItem,
  RunListResponse,
  SettingsView,
} from "../types.js";

/** Hash every file of a directory tree: relPath -> sha256. */
function snapshotTree(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else out[path.relative(root, full)] = crypto.createHash("sha256").update(fs.readFileSync(full)).digest("hex");
    }
  };
  walk(root);
  return out;
}

function listAllFiles(root: string): string[] {
  return Object.keys(snapshotTree(root)).map((rel) => path.join(root, rel));
}

describe("@front-test/dashboard runs API", () => {
  const previousHome = process.env.FRONT_TEST_HOME;
  let home: string;
  let projectDir: string;
  let server: http.Server;
  let baseUrl: string;
  let port: number;
  let target: http.Server;
  let targetUrl: string;

  async function waitForTerminal(id: string, timeoutMs = 60000): Promise<RunListItem> {
    // Consume the SSE stream until the `end` event.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${baseUrl}/api/runs/${id}/events`, { signal: controller.signal });
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("text/event-stream");
      const reader = res.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      const seen: string[] = [];
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let idx: number;
        while ((idx = buffer.indexOf("\n\n")) >= 0) {
          const chunk = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          const line = chunk.split("\n").find((l) => l.startsWith("data: "));
          if (!line) continue;
          const event = JSON.parse(line.slice(6)) as { type: string; run?: RunListItem };
          seen.push(event.type);
          if (event.type === "end") {
            await reader.cancel();
            expect(seen[0]).toBe("state");
            return event.run!;
          }
        }
      }
      throw new Error(`SSE stream closed without end event (saw: ${seen.join(",")})`);
    } finally {
      clearTimeout(timer);
    }
  }

  async function postJson(pathname: string, body: unknown, method = "POST") {
    return fetch(`${baseUrl}${pathname}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  beforeAll(async () => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), "front-test-home-"));
    process.env.FRONT_TEST_HOME = home;

    projectDir = fs.mkdtempSync(path.join(os.tmpdir(), "front-test-target-"));
    fs.writeFileSync(
      path.join(projectDir, "package.json"),
      JSON.stringify({
        name: "sample-vite-react",
        dependencies: { react: "^18.0.0" },
        devDependencies: { vite: "^6.0.0" },
        scripts: { test: "vitest run" },
      }),
    );
    fs.mkdirSync(path.join(projectDir, "src"));
    fs.writeFileSync(
      path.join(projectDir, "src", "App.tsx"),
      `export function App() {
  const load = () => fetch("/api/items");
  return (<div><Route path="/dashboard" /><form onSubmit={load}><button data-testid="save" aria-label="Save">Save</button></form></div>);
}\n`,
    );

    target = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="description" content="Front Test local target page"><title>Front Test Local Target</title></head><body><main><h1>Hello Front Test</h1></main></body></html>',
      );
    });
    await new Promise<void>((resolve) => target.listen(0, "127.0.0.1", resolve));
    const addr = target.address();
    targetUrl = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}/`;

    const started = await startDashboardServer({ port: 0, staticDir: path.join(home, "no-ui") });
    server = started.server;
    baseUrl = started.url;
    port = started.port;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await new Promise<void>((resolve) => target.close(() => resolve()));
    fs.rmSync(home, { recursive: true, force: true });
    fs.rmSync(projectDir, { recursive: true, force: true });
    if (previousHome === undefined) delete process.env.FRONT_TEST_HOME;
    else process.env.FRONT_TEST_HOME = previousHome;
  });

  it("binds to 127.0.0.1 only", () => {
    const addr = server.address();
    expect(typeof addr === "object" && addr ? addr.address : "").toBe("127.0.0.1");
    expect(baseUrl.startsWith("http://127.0.0.1:")).toBe(true);
  });

  it("starts with an empty history and no legacy endpoints", async () => {
    const res = await fetch(`${baseUrl}/api/runs`);
    expect(res.status).toBe(200);
    expect(((await res.json()) as RunListResponse).runs).toEqual([]);

    for (const legacy of ["/api/overview", "/api/run", "/api/signoff", "/api/plan", "/api/audit-url", "/api/media"]) {
      const r = await fetch(`${baseUrl}${legacy}`, {
        method: legacy === "/api/overview" || legacy === "/api/media" ? "GET" : "POST",
        headers: { "Content-Type": "application/json" },
        body: legacy === "/api/overview" || legacy === "/api/media" ? undefined : "{}",
      });
      expect(r.status, legacy).toBe(404);
    }
  });

  it("rejects invalid run requests with 400", async () => {
    const bad = [
      { type: "url", target: "not-a-url" },
      { type: "url", target: "ftp://example.com" },
      { type: "url", target: "javascript:alert(1)" },
      { type: "project", target: path.join(home, "does-not-exist") },
      { type: "shell", target: "rm -rf /" },
      { type: "url" },
    ];
    for (const body of bad) {
      const res = await postJson("/api/runs", body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
  });

  it("rejects non-loopback Host headers and cross-site origins", async () => {
    const status = (headers: Record<string, string>) =>
      new Promise<number>((resolve, reject) => {
        const req = http.request(
          { host: "127.0.0.1", port, path: "/api/runs", method: "GET", headers },
          (res) => {
            res.resume();
            resolve(res.statusCode ?? 0);
          },
        );
        req.on("error", reject);
        req.end();
      });
    expect(await status({ Host: "evil.example.com" })).toBe(403);
    expect(await status({ Host: `127.0.0.1:${port}`, Origin: "https://evil.example.com" })).toBe(403);
    expect(await status({ Host: `localhost:${port}`, Origin: `http://localhost:4181` })).toBe(200);

    const form = await fetch(`${baseUrl}/api/runs`, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ type: "url", target: targetUrl }),
    });
    expect(form.status).toBe(415);
  });

  it("runs a URL audit end-to-end: queued → running → passed, with report, screenshots and SSE", async () => {
    const res = await postJson("/api/runs", {
      type: "url",
      target: targetUrl,
      options: { maxPages: 1 },
      lang: "en",
    });
    expect(res.status).toBe(202);
    const { run } = (await res.json()) as CreateRunResponse;
    expect(run.type).toBe("url");
    expect(["queued", "running"]).toContain(run.status);

    const finalRun = await waitForTerminal(run.id);
    expect(finalRun.status).toBe("passed");
    expect(finalRun.durationMs).toBeGreaterThanOrEqual(0);

    const detailRes = await fetch(`${baseUrl}/api/runs/${run.id}`);
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()) as RunDetailResponse;
    expect(detail.run.status).toBe("passed");
    expect(detail.run.summary.pages).toBe(1);
    expect(detail.pages).toHaveLength(1);
    expect(detail.pages[0]!.ok).toBe(true);
    expect(detail.issues.filter((i) => i.severity === "critical" || i.severity === "serious")).toEqual([]);
    expect(detail.screenshots.map((s) => s.viewport).sort()).toEqual(["desktop", "mobile"]);
    expect(detail.downloads.html).not.toBeNull();
    expect(detail.downloads.json).not.toBeNull();

    const shot = await fetch(`${baseUrl}${detail.screenshots[0]!.url}`);
    expect(shot.status).toBe(200);
    expect(shot.headers.get("content-type")).toBe("image/png");

    const html = await fetch(`${baseUrl}${detail.downloads.html}`);
    expect(html.status).toBe(200);
    expect(html.headers.get("content-type")).toContain("text/html");

    const json = await fetch(`${baseUrl}${detail.downloads.json}`);
    expect(json.status).toBe(200);
    expect(((await json.json()) as { issues: unknown[] }).issues).toBeInstanceOf(Array);

    const list = (await (await fetch(`${baseUrl}/api/runs`)).json()) as RunListResponse;
    expect(list.runs.map((r) => r.id)).toContain(run.id);
  }, 90000);

  it("scans a local project read-only and exposes the generated plan & spec", async () => {
    const before = snapshotTree(projectDir);

    const res = await postJson("/api/runs", { type: "project", target: projectDir, lang: "zh-TW" });
    expect(res.status).toBe(202);
    const { run } = (await res.json()) as CreateRunResponse;
    const finalRun = await waitForTerminal(run.id);
    expect(["passed", "failed"]).toContain(finalRun.status);

    const detail = (await (await fetch(`${baseUrl}/api/runs/${run.id}`)).json()) as RunDetailResponse;
    expect(detail.run.lang).toBe("zh-TW");
    expect(detail.plan).not.toBeNull();
    expect(detail.plan!.routes).toContain("/dashboard");
    expect(detail.plan!.markdown).toContain("/dashboard");
    expect(detail.plan!.spec).toContain("test(");

    // Target project must be byte-for-byte unchanged with no new files.
    expect(snapshotTree(projectDir)).toEqual(before);
  }, 90000);

  it("serves artifacts only from the run dir — traversal attempts get 403", async () => {
    const { runs } = (await (await fetch(`${baseUrl}/api/runs`)).json()) as RunListResponse;
    const id = runs[0]!.id;

    // Plant a secret next to the runs directory that must never be reachable.
    fs.writeFileSync(path.join(home, "secret.txt"), "top secret");

    const payloads = [
      "..%2F..%2Fsecret.txt",
      "..%2F..%2F..%2Fetc%2Fpasswd",
      "%2Fetc%2Fpasswd",
      "..%5C..%5Csecret.txt",
      "screenshots%2F..%2F..%2F..%2Fsecret.txt",
      "C%3A%5CWindows%5Cwin.ini",
    ];
    for (const payload of payloads) {
      const res = await fetch(`${baseUrl}/api/runs/${id}/artifacts/${payload}`);
      expect(res.status, payload).toBe(403);
      expect(await res.text()).not.toContain("top secret");
    }

    // Raw (unencoded) dot-dot traversal must also return 403.
    const rawTraversalStatus = await new Promise<number>((resolve, reject) => {
      const req = http.request(
        {
          host: "127.0.0.1",
          port,
          path: `/api/runs/${id}/artifacts/../../secret.txt`,
          method: "GET",
        },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      );
      req.on("error", reject);
      req.end();
    });
    expect(rawTraversalStatus).toBe(403);

    const missing = await fetch(`${baseUrl}/api/runs/${id}/artifacts/nope.png`);
    expect(missing.status).toBe(404);

    const badId = await fetch(`${baseUrl}/api/runs/..%2F..%2Fsecret/artifacts/x`);
    expect(badId.status).toBe(404);
  });

  it("saves optional reviewer notes inside the run dir only", async () => {
    const { runs } = (await (await fetch(`${baseUrl}/api/runs`)).json()) as RunListResponse;
    const id = runs[0]!.id;
    const before = snapshotTree(projectDir);

    const res = await postJson(`/api/runs/${id}/notes`, { notes: "Looks fine on mobile." });
    expect(res.status).toBe(200);

    const notesFile = path.join(home, "runs", id, "notes.md");
    expect(fs.readFileSync(notesFile, "utf8")).toBe("Looks fine on mobile.");
    const detail = (await (await fetch(`${baseUrl}/api/runs/${id}`)).json()) as RunDetailResponse;
    expect(detail.notes).toBe("Looks fine on mobile.");
    expect(snapshotTree(projectDir)).toEqual(before);

    const tooLong = await postJson(`/api/runs/${id}/notes`, { notes: "x".repeat(20001) });
    expect(tooLong.status).toBe(400);
  });

  it("reads and updates settings without exposing secrets", async () => {
    const initial = (await (await fetch(`${baseUrl}/api/settings`)).json()) as SettingsView;
    expect(initial.dataDir).toBe(home);
    expect(initial.retention.keep).toBe(50);

    const res = await postJson(
      "/api/settings",
      { language: "zh-TW", retention: { keep: 10, olderThanDays: 30 } },
      "PUT",
    );
    expect(res.status).toBe(200);
    const updated = (await res.json()) as SettingsView;
    expect(updated).toEqual({
      language: "zh-TW",
      retention: { keep: 10, olderThanDays: 30 },
      dataDir: home,
    });

    const cfg = JSON.parse(fs.readFileSync(path.join(home, "config.json"), "utf8")) as Record<string, unknown>;
    expect(cfg["lang"]).toBe("zh-TW");

    // A stored LLM key must never be echoed back.
    fs.writeFileSync(
      path.join(home, "config.json"),
      JSON.stringify({ ...cfg, llm: { provider: "openai", apiKey: "sk-test-secret-1234" } }),
    );
    const text = await (await fetch(`${baseUrl}/api/settings`)).text();
    expect(text).not.toContain("sk-test-secret");

    const bad = await postJson("/api/settings", { language: "fr" }, "PUT");
    expect(bad.status).toBe(400);
  });

  it("deletes a single run and clears all history", async () => {
    const { runs } = (await (await fetch(`${baseUrl}/api/runs`)).json()) as RunListResponse;
    expect(runs.length).toBeGreaterThanOrEqual(2);
    const victim = runs[0]!.id;

    const del = await fetch(`${baseUrl}/api/runs/${victim}`, { method: "DELETE" });
    expect(del.status).toBe(200);
    expect((await fetch(`${baseUrl}/api/runs/${victim}`)).status).toBe(404);
    expect(fs.existsSync(path.join(home, "runs", victim))).toBe(false);

    const clean = await postJson("/api/runs/clean", { all: true });
    expect(clean.status).toBe(200);
    expect(((await clean.json()) as { removed: number }).removed).toBe(runs.length - 1);
    const after = (await (await fetch(`${baseUrl}/api/runs`)).json()) as RunListResponse;
    expect(after.runs).toEqual([]);
  });

  it("never writes files outside FRONT_TEST_HOME (target project untouched, all artifacts inside home)", async () => {
    const before = snapshotTree(projectDir);
    const res = await postJson("/api/runs", { type: "url", target: targetUrl, options: { maxPages: 1 } });
    const { run } = (await res.json()) as CreateRunResponse;
    await waitForTerminal(run.id);

    const realHome = fs.realpathSync(home);
    const runDirAbs = path.join(home, "runs", run.id);
    const files = listAllFiles(runDirAbs);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const rel = path.relative(realHome, fs.realpathSync(file));
      expect(rel.startsWith("..") || path.isAbsolute(rel), file).toBe(false);
    }
    expect(snapshotTree(projectDir)).toEqual(before);
  }, 90000);
});
