import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_REPO_ROOT, startDashboardServer } from "../server.js";
import type {
  OverviewResponse,
  PlanProjectResponse,
  SignoffResponse,
  UrlAuditResponse,
} from "../types.js";

describe("@front-test/dashboard HTTP server", () => {
  let server: http.Server;
  let baseUrl: string;
  const tempDirs: string[] = [];

  function createTempProject(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "front-test-dash-"));
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "temp-dashboard-project", private: true }),
      "utf8",
    );
    tempDirs.push(dir);
    return dir;
  }

  beforeAll(async () => {
    const started = await startDashboardServer({
      port: 0,
      defaultProjectDir: DEFAULT_REPO_ROOT,
    });
    server = started.server;
    baseUrl = started.url;
  });

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir && fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => {
        if (err) {
          reject(err);
          return;
        }
        resolve();
      });
    });
  });

  it("GET /api/overview returns complete repo structure (git, integrity, e2e, coverage, openapi, docs, media)", async () => {
    const res = await fetch(`${baseUrl}/api/overview`);
    expect(res.status).toBe(200);

    const data = (await res.json()) as OverviewResponse;
    expect(data.projectDir).toBe(DEFAULT_REPO_ROOT);
    expect(data.projectName).toBe("front-test");

    // Git
    expect(data.git.isRepo).toBe(true);
    expect(data.git.branch.length).toBeGreaterThan(0);
    expect(data.git.commit.length).toBeGreaterThanOrEqual(7);
    expect(typeof data.git.clean).toBe("boolean");

    // Integrity
    expect(data.integrity.available).toBe(true);
    expect(typeof data.integrity.passed).toBe("boolean");
    expect(data.integrity.summary.length).toBeGreaterThan(0);

    // E2E
    expect(typeof data.e2e.available).toBe("boolean");
    expect(Array.isArray(data.e2e.specs)).toBe(true);
    if (data.e2e.available) {
      expect(data.e2e.total).toBeGreaterThan(0);
      expect(data.e2e.specs.length).toBeGreaterThan(0);
    }

    // Coverage
    expect(Array.isArray(data.coverage)).toBe(true);
    for (const pkg of data.coverage) {
      expect(pkg.packageName.length).toBeGreaterThan(0);
      expect(typeof pkg.lines.pct).toBe("number");
      expect(typeof pkg.statements.pct).toBe("number");
      expect(typeof pkg.functions.pct).toBe("number");
      expect(typeof pkg.branches.pct).toBe("number");
      expect(typeof pkg.meetsThreshold).toBe("boolean");
    }

    // OpenAPI
    expect(data.openapi).not.toBeNull();
    expect(data.openapi).toHaveProperty("openapi");
    expect(data.openapi).toHaveProperty("paths");

    // Docs
    expect(data.docs.length).toBeGreaterThan(0);
    expect(data.docs.some((doc) => doc.kind === "batch")).toBe(true);
    expect(data.docs.some((doc) => doc.kind === "template")).toBe(true);

    // Media
    expect(Array.isArray(data.media)).toBe(true);
    for (const item of data.media) {
      expect(item.url.startsWith("/api/media?")).toBe(true);
    }

    // Preview links & 8-item checklist
    expect(data.previewLinks).toEqual({
      webUrl: "http://127.0.0.1:4173",
      storybookUrl: "http://127.0.0.1:6006",
      playwrightReportUrl: "http://127.0.0.1:9323",
    });
    expect(data.defaultChecklist).toHaveLength(8);
  });

  it("GET /api/overview returns 400 for non-existent or invalid projectDir", async () => {
    const res = await fetch(
      `${baseUrl}/api/overview?projectDir=${encodeURIComponent("/path/that/does/not/exist")}`,
    );
    expect(res.status).toBe(400);
  });

  it("POST /api/run rejects non-whitelisted or shell-injection scripts with 400", async () => {
    const forbiddenScripts = [
      "rm -rf /",
      "verify && echo pwned",
      "verify; ls",
      "nonexistent-script",
    ];

    for (const script of forbiddenScripts) {
      const res = await fetch(`${baseUrl}/api/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ script }),
      });
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error: string };
      expect(body.error).toContain("not allowed");
    }
  });

  it("GET /api/media blocks path traversal with 403 and streams valid PNG from test-results", async () => {
    const tmpProject = createTempProject();
    const testResultsDir = path.join(tmpProject, "test-results");
    fs.mkdirSync(testResultsDir, { recursive: true });

    // Minimal valid 1x1 PNG bytes
    const pngBytes = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64",
    );
    fs.writeFileSync(path.join(testResultsDir, "desktop-1280x800.png"), pngBytes);

    // Path traversal attempts must all be rejected with 403
    const traversalPayloads = [
      "../package.json",
      "test-results/../../package.json",
      "test-results/../package.json",
      "package.json",
      "test-results/secret.txt",
    ];

    for (const file of traversalPayloads) {
      const res = await fetch(
        `${baseUrl}/api/media?projectDir=${encodeURIComponent(tmpProject)}&file=${encodeURIComponent(file)}`,
      );
      expect(res.status).toBe(403);
    }

    // Valid PNG inside test-results must return 200 image/png
    const validRes = await fetch(
      `${baseUrl}/api/media?projectDir=${encodeURIComponent(tmpProject)}&file=${encodeURIComponent("test-results/desktop-1280x800.png")}`,
    );
    expect(validRes.status).toBe(200);
    expect(validRes.headers.get("content-type")).toBe("image/png");
    const receivedBytes = Buffer.from(await validRes.arrayBuffer());
    expect(receivedBytes.equals(pngBytes)).toBe(true);
  });

  it("POST /api/signoff writes valid Markdown report inside temporary project and returns 200", async () => {
    const tmpProject = createTempProject();

    const payload = {
      batchId: "batch-03 / release",
      reviewer: "QA Engineer",
      projectDir: tmpProject,
      checklist: [
        { id: "c1", label: "防作弊檢查通過", checked: true },
        { id: "c2", label: "E2E 錄影已檢視", checked: false },
      ],
      notes: "桌面與手機截圖皆已確認，無版面跑版。",
    };

    const res = await fetch(`${baseUrl}/api/signoff`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    expect(res.status).toBe(200);

    const data = (await res.json()) as SignoffResponse;
    expect(data.ok).toBe(true);
    expect(data.filePath.startsWith(path.join(tmpProject, "docs", "reports"))).toBe(true);
    expect(path.basename(data.filePath)).toMatch(/^signoff-batch-03-release-.*\.md$/);
    expect(fs.existsSync(data.filePath)).toBe(true);

    const written = fs.readFileSync(data.filePath, "utf8");
    expect(written).toBe(data.markdown);
    expect(written).toContain("# 批次簽核報告：batch-03 / release");
    expect(written).toContain("QA Engineer");
    expect(written).toContain("- [x] 防作弊檢查通過");
    expect(written).toContain("- [ ] E2E 錄影已檢視");
    expect(written).toContain("桌面與手機截圖皆已確認，無版面跑版。");
  });

  it("POST /api/plan scans a project directory and writes front-test.plan.md & front-test.generated.spec.ts", async () => {
    const tmpProject = createTempProject();
    fs.writeFileSync(
      path.join(tmpProject, "package.json"),
      JSON.stringify({
        name: "sample-vite-react",
        dependencies: { react: "^18.0.0" },
        devDependencies: { vite: "^6.0.0" },
      }),
      "utf8",
    );
    fs.mkdirSync(path.join(tmpProject, "src"), { recursive: true });
    fs.writeFileSync(
      path.join(tmpProject, "src", "App.tsx"),
      `
      export function App() {
        const load = () => fetch("/api/items");
        return (
          <div>
            <Route path="/dashboard" />
            <form onSubmit={load}>
              <button data-testid="submit-btn" aria-label="Submit">Save</button>
            </form>
          </div>
        );
      }
      `,
      "utf8",
    );

    const res = await fetch(`${baseUrl}/api/plan`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectDir: tmpProject }),
    });
    expect(res.status).toBe(200);

    const data = (await res.json()) as PlanProjectResponse;
    expect(data.ok).toBe(true);
    expect(data.framework).toContain("React");
    expect(data.routes).toContain("/dashboard");
    expect(data.routeCount).toBeGreaterThanOrEqual(1);
    expect(data.formsCount).toBeGreaterThanOrEqual(1);
    expect(data.buttonsCount).toBeGreaterThanOrEqual(1);
    expect(data.testIds).toContain("submit-btn");
    expect(data.apiEndpoints).toContain("/api/items");
    expect(data.apiCount).toBeGreaterThanOrEqual(1);
    expect(data.planMarkdown).toContain("/dashboard");
    expect(data.generatedSpec).toContain("test.describe");
    expect(data.planFilePath).not.toBeNull();
    expect(data.specFilePath).not.toBeNull();
    expect(fs.existsSync(data.planFilePath!)).toBe(true);
    expect(fs.existsSync(data.specFilePath!)).toBe(true);

    // Invalid projectDir returns 400
    const badRes = await fetch(`${baseUrl}/api/plan`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectDir: "/non-existent-front-test-dir" }),
    });
    expect(badRes.status).toBe(400);
  });

  it("POST /api/audit-url rejects invalid URLs with 400 and audits a live local HTTP page with screenshots", async () => {
    const invalidUrls = [
      "",
      "not-a-url",
      "ftp://example.com",
      "file:///etc/passwd",
      "javascript:alert(1)",
    ];

    for (const badUrl of invalidUrls) {
      const res = await fetch(`${baseUrl}/api/audit-url`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: badUrl }),
      });
      expect(res.status).toBe(400);
    }

    // Spin up a minimal clean local HTTP server to test real URL audit + /api/media streaming
    const targetServer = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(
        "<!doctype html><html lang=\"en\"><head><title>Audit Target</title></head><body><main><h1>Hello Front Test</h1></main></body></html>",
      );
    });
    await new Promise<void>((resolve) => targetServer.listen(0, "127.0.0.1", resolve));
    const addr = targetServer.address();
    const targetPort = typeof addr === "object" && addr ? addr.port : 0;
    const tmpProject = createTempProject();

    try {
      const res = await fetch(`${baseUrl}/api/audit-url`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: `http://127.0.0.1:${targetPort}/`,
          maxPages: 1,
          projectDir: tmpProject,
        }),
      });
      expect(res.status).toBe(200);

      const data = (await res.json()) as UrlAuditResponse;
      expect(data.ok).toBe(true);
      expect(data.summary.totalPages).toBe(1);
      expect(data.summary.passedPages).toBe(1);
      expect(data.summary.pageErrors).toBe(0);
      expect(data.summary.consoleErrors).toBe(0);
      expect(data.screenshots.length).toBeGreaterThanOrEqual(2);

      // Verify returned screenshot URL streams valid PNG via /api/media
      const desktopShot = data.screenshots.find((s) => s.viewport === "desktop");
      expect(desktopShot).toBeDefined();
      const imgRes = await fetch(`${baseUrl}${desktopShot!.url}`);
      expect(imgRes.status).toBe(200);
      expect(imgRes.headers.get("content-type")).toBe("image/png");
    } finally {
      await new Promise<void>((resolve) => targetServer.close(() => resolve()));
    }
  }, 30000);
});
