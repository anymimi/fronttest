import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import {
  ForbiddenError,
  asBillingSubject,
  asProjectImportSubject,
  asProjectSubject,
  asTenantSubject,
  assertCan,
  defineAbilityFor,
  type AuthActor,
} from "../auth/abilities.js";
import {
  FreeTierLimitError,
  SlidingWindowRateLimiter,
  assertImportPayloadSize,
  assertProjectQuota,
} from "../limits/freeTier.js";
import { createApiServer } from "../server.js";

const TENANT_A = "11111111-1111-4111-8111-111111111111";
const TENANT_B = "22222222-2222-4222-8222-222222222222";

describe("CASL role ability matrix (owner / editor / viewer)", () => {
  const owner: AuthActor = { userId: "u-owner", tenantId: TENANT_A, role: "owner" };
  const editor: AuthActor = { userId: "u-editor", tenantId: TENANT_A, role: "editor" };
  const viewer: AuthActor = { userId: "u-viewer", tenantId: TENANT_A, role: "viewer" };

  it("grants owner full project/import/tenant control within own tenant only", () => {
    const ability = defineAbilityFor(owner);
    const ownTenant = asTenantSubject({ id: TENANT_A });
    const otherTenant = asTenantSubject({ id: TENANT_B });
    const ownProject = asProjectSubject({ id: "p1", tenantId: TENANT_A });
    const otherProject = asProjectSubject({ id: "p2", tenantId: TENANT_B });
    const ownImport = asProjectImportSubject({ projectId: "p1", tenantId: TENANT_A });
    const otherImport = asProjectImportSubject({ projectId: "p2", tenantId: TENANT_B });

    expect(ability.can("manage", ownTenant)).toBe(true);
    expect(ability.can("read", ownProject)).toBe(true);
    expect(ability.can("create", ownProject)).toBe(true);
    expect(ability.can("update", ownProject)).toBe(true);
    expect(ability.can("delete", ownProject)).toBe(true);
    expect(ability.can("import", ownImport)).toBe(true);
    expect(ability.can("delete", ownImport)).toBe(true);
    expect(ability.can("read", asBillingSubject({ tenantId: TENANT_A }))).toBe(true);

    // Cross-tenant must always be denied even for owner
    expect(ability.can("read", otherTenant)).toBe(false);
    expect(ability.can("read", otherProject)).toBe(false);
    expect(ability.can("delete", otherProject)).toBe(false);
    expect(ability.can("import", otherImport)).toBe(false);
  });

  it("allows editor to read/create/update/import within own tenant, but denies delete and billing", () => {
    const ability = defineAbilityFor(editor);
    const ownProject = asProjectSubject({ id: "p1", tenantId: TENANT_A });
    const ownImport = asProjectImportSubject({ projectId: "p1", tenantId: TENANT_A });
    const ownTenant = asTenantSubject({ id: TENANT_A });

    expect(ability.can("read", ownTenant)).toBe(true);
    expect(ability.can("update", ownTenant)).toBe(false);
    expect(ability.can("read", ownProject)).toBe(true);
    expect(ability.can("create", ownProject)).toBe(true);
    expect(ability.can("update", ownProject)).toBe(true);
    expect(ability.can("delete", ownProject)).toBe(false);
    expect(ability.can("import", ownImport)).toBe(true);
    expect(ability.can("delete", ownImport)).toBe(false);
    expect(ability.can("read", asBillingSubject({ tenantId: TENANT_A }))).toBe(false);
    expect(ability.can("create", asProjectSubject({ tenantId: TENANT_B }))).toBe(false);
  });

  it("restricts viewer to read-only within own tenant and throws ForbiddenError on assertCan", () => {
    const ability = defineAbilityFor(viewer);
    const ownProject = asProjectSubject({ id: "p1", tenantId: TENANT_A });
    const ownImport = asProjectImportSubject({ projectId: "p1", tenantId: TENANT_A });

    expect(ability.can("read", ownProject)).toBe(true);
    expect(ability.can("read", ownImport)).toBe(true);
    expect(ability.can("create", ownProject)).toBe(false);
    expect(ability.can("update", ownProject)).toBe(false);
    expect(ability.can("delete", ownProject)).toBe(false);
    expect(ability.can("import", ownImport)).toBe(false);

    expect(() => assertCan(viewer, "create", ownProject)).toThrow(ForbiddenError);
    expect(() =>
      assertCan(viewer, "read", asProjectSubject({ tenantId: TENANT_B })),
    ).toThrow(ForbiddenError);
  });
});

describe("Free tier abuse prevention limits", () => {
  it("enforces per-tenant project count quota", () => {
    expect(() => assertProjectQuota(0, { maxProjectsPerTenant: 3 })).not.toThrow();
    expect(() => assertProjectQuota(2, { maxProjectsPerTenant: 3 })).not.toThrow();

    expect(() => assertProjectQuota(3, { maxProjectsPerTenant: 3 })).toThrowError(
      FreeTierLimitError,
    );
    try {
      assertProjectQuota(3, { maxProjectsPerTenant: 3 });
    } catch (err) {
      expect(err).toBeInstanceOf(FreeTierLimitError);
      expect((err as FreeTierLimitError).code).toBe("PROJECT_LIMIT_EXCEEDED");
      expect((err as FreeTierLimitError).statusCode).toBe(403);
    }
  });

  it("enforces UTF-8 byte size ceiling for HTML capture imports", () => {
    // Each Chinese char is 3 bytes in UTF-8
    const multibyteOk = "中".repeat(10); // 30 bytes
    expect(assertImportPayloadSize(multibyteOk, { maxImportPayloadBytes: 30 })).toBe(30);

    const multibyteTooBig = "中".repeat(11); // 33 bytes
    expect(() =>
      assertImportPayloadSize(multibyteTooBig, { maxImportPayloadBytes: 30 }),
    ).toThrowError(FreeTierLimitError);

    try {
      assertImportPayloadSize(multibyteTooBig, { maxImportPayloadBytes: 30 });
    } catch (err) {
      expect((err as FreeTierLimitError).code).toBe("IMPORT_PAYLOAD_TOO_LARGE");
      expect((err as FreeTierLimitError).statusCode).toBe(413);
    }
  });

  it("enforces sliding-window API rate limit and recovers after window expires", () => {
    let fakeNow = 1_000_000;
    const limiter = new SlidingWindowRateLimiter({
      maxRequests: 3,
      windowMs: 10_000,
      now: () => fakeNow,
    });

    expect(limiter.consume("tenantA:u1").remaining).toBe(2);
    fakeNow += 1_000;
    expect(limiter.consume("tenantA:u1").remaining).toBe(1);
    fakeNow += 1_000;
    expect(limiter.consume("tenantA:u1").remaining).toBe(0);

    expect(() => limiter.consume("tenantA:u1")).toThrowError(FreeTierLimitError);
    try {
      limiter.consume("tenantA:u1");
    } catch (err) {
      expect((err as FreeTierLimitError).code).toBe("RATE_LIMIT_EXCEEDED");
      expect((err as FreeTierLimitError).statusCode).toBe(429);
      expect((err as FreeTierLimitError).retryAfterSec).toBeGreaterThanOrEqual(1);
    }

    // Separate key is unaffected
    expect(limiter.consume("tenantB:u2").allowed).toBe(true);

    // Advance past window for first timestamp
    fakeNow += 9_000;
    expect(limiter.consume("tenantA:u1").allowed).toBe(true);
  });
});

describe("HTTP API server (auth, tenant switch, core sanitizer import, limits, billing 501)", () => {
  const servers: Array<ReturnType<typeof createApiServer>> = [];

  async function startServer(options?: Parameters<typeof createApiServer>[0]) {
    const server = createApiServer(options);
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address() as AddressInfo;
    return `http://127.0.0.1:${addr.port}`;
  }

  afterEach(async () => {
    while (servers.length > 0) {
      const server = servers.pop();
      if (server) {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    }
  });

  async function login(
    baseUrl: string,
    payload: { userId: string; tenantId: string; role: "owner" | "editor" | "viewer" },
  ): Promise<string> {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { token: string };
    return data.token;
  }

  it("returns 501 Not Implemented for all /api/billing/* routes by default", async () => {
    const baseUrl = await startServer();

    for (const [method, path] of [
      ["GET", "/api/billing"],
      ["GET", "/api/billing/plans"],
      ["POST", "/api/billing/checkout"],
      ["POST", "/api/billing/webhook"],
    ] as const) {
      const res = await fetch(`${baseUrl}${path}`, { method });
      expect(res.status).toBe(501);
      const body = (await res.json()) as { error: string };
      expect(body.error).toBe("BILLING_DISABLED");
    }
  });

  it("enforces login, tenant switching, CASL roles, and core XSS sanitization on HTML capture import", async () => {
    const baseUrl = await startServer({
      limits: {
        maxProjectsPerTenant: 2,
        maxImportPayloadBytes: 4096,
        rateLimitMaxRequests: 100,
      },
    });

    const ownerToken = await login(baseUrl, {
      userId: "u-1",
      tenantId: TENANT_A,
      role: "owner",
    });
    const viewerToken = await login(baseUrl, {
      userId: "u-2",
      tenantId: TENANT_A,
      role: "viewer",
    });
    const editorToken = await login(baseUrl, {
      userId: "u-3",
      tenantId: TENANT_A,
      role: "editor",
    });

    // Viewer cannot create a project
    const viewerCreate = await fetch(`${baseUrl}/api/projects`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${viewerToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Blocked Project" }),
    });
    expect(viewerCreate.status).toBe(403);

    // Owner creates project in Tenant A
    const createRes = await fetch(`${baseUrl}/api/projects`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${ownerToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Tenant A Landing" }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { project: { id: string } };
    const projectId = created.project.id;

    // Editor imports captured HTML containing XSS vectors -> @front-test/core strips them
    const importRes = await fetch(`${baseUrl}/api/projects/${projectId}/imports`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${editorToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        sourceUrl: "https://example.com/pricing",
        title: "Captured Pricing",
        capturedAt: "2026-12-08T00:00:00.000Z",
        html: '<div onclick="alert(1)"><script>evil()</script><p>Safe Text</p></div>',
      }),
    });
    expect(importRes.status).toBe(201);
    const importBody = (await importRes.json()) as {
      document: { nodes: Array<{ html?: string }> };
    };
    const sanitizedHtml = importBody.document.nodes[0]?.html ?? "";
    expect(sanitizedHtml).toContain("Safe Text");
    expect(sanitizedHtml).not.toContain("<script");
    expect(sanitizedHtml).not.toContain("onclick");

    // Editor cannot delete project (403)
    const editorDelete = await fetch(`${baseUrl}/api/projects/${projectId}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${editorToken}` },
    });
    expect(editorDelete.status).toBe(403);

    // Switch tenant to Tenant B -> listProjects returns 0 projects (isolated from Tenant A)
    const switchRes = await fetch(`${baseUrl}/api/auth/switch-tenant`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${ownerToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ tenantId: TENANT_B, role: "owner" }),
    });
    expect(switchRes.status).toBe(200);
    const switched = (await switchRes.json()) as { token: string };

    const tenantBList = await fetch(`${baseUrl}/api/projects`, {
      headers: { authorization: `Bearer ${switched.token}` },
    });
    expect(tenantBList.status).toBe(200);
    const tenantBBody = (await tenantBList.json()) as { projects: unknown[] };
    expect(tenantBBody.projects).toHaveLength(0);

    // Owner deletes project in Tenant A
    const ownerDelete = await fetch(`${baseUrl}/api/projects/${projectId}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(ownerDelete.status).toBe(200);
  });

  it("enforces project quota (403), import size limit (413), and API rate limit (429)", async () => {
    const baseUrl = await startServer({
      limits: {
        maxProjectsPerTenant: 1,
        maxImportPayloadBytes: 256,
        rateLimitMaxRequests: 6,
        rateLimitWindowMs: 60_000,
      },
    });

    const token = await login(baseUrl, {
      userId: "u-limit",
      tenantId: TENANT_A,
      role: "owner",
    });

    // 1st project succeeds
    const p1 = await fetch(`${baseUrl}/api/projects`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "P1" }),
    });
    expect(p1.status).toBe(201);
    const { project } = (await p1.json()) as { project: { id: string } };

    // 2nd project hits free tier quota (403)
    const p2 = await fetch(`${baseUrl}/api/projects`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "P2" }),
    });
    expect(p2.status).toBe(403);
    expect(((await p2.json()) as { error: string }).error).toBe(
      "PROJECT_LIMIT_EXCEEDED",
    );

    // Oversized HTML capture import hits 413
    const hugeImport = await fetch(`${baseUrl}/api/projects/${project.id}/imports`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        sourceUrl: "https://example.com",
        title: "Huge",
        capturedAt: "2026-12-08T00:00:00.000Z",
        html: "<div>" + "x".repeat(500) + "</div>",
      }),
    });
    expect(hugeImport.status).toBe(413);
    expect(((await hugeImport.json()) as { error: string }).error).toBe(
      "IMPORT_PAYLOAD_TOO_LARGE",
    );

    // Exhaust remaining rate limit budget for this user key
    let hit429 = false;
    for (let i = 0; i < 10; i++) {
      const r = await fetch(`${baseUrl}/api/projects`, {
        headers: { authorization: `Bearer ${token}` },
      });
      if (r.status === 429) {
        hit429 = true;
        expect(r.headers.get("retry-after")).toBeTruthy();
        break;
      }
    }
    expect(hit429).toBe(true);
  });
});
