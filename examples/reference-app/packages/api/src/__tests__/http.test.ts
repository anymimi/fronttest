import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApiServer } from "../server.js";

const TENANT_A = "11111111-1111-4111-8111-111111111111";
const TENANT_B = "22222222-2222-4222-8222-222222222222";

async function listenEphemeral(server: Server): Promise<string> {
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address() as AddressInfo;
  return `http://127.0.0.1:${addr.port}`;
}

async function closeServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

async function login(
  baseUrl: string,
  payload: {
    userId: string;
    tenantId: string;
    role: "owner" | "editor" | "viewer";
    email?: string;
  },
): Promise<string> {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  expect(res.status).toBe(200);
  const body = (await res.json()) as { token: string };
  return body.token;
}

describe("Real HTTP API server contract tests (zero HTTP mocking)", () => {
  const mainServer = createApiServer({
    limits: {
      maxProjectsPerTenant: 2,
      maxImportPayloadBytes: 512,
      rateLimitMaxRequests: 100,
      rateLimitWindowMs: 60_000,
    },
  });
  const rateLimitServer = createApiServer({
    limits: {
      maxProjectsPerTenant: 5,
      maxImportPayloadBytes: 1024,
      rateLimitMaxRequests: 3,
      rateLimitWindowMs: 60_000,
    },
  });

  let baseUrl = "";
  let rateLimitBaseUrl = "";

  beforeAll(async () => {
    baseUrl = await listenEphemeral(mainServer);
    rateLimitBaseUrl = await listenEphemeral(rateLimitServer);
  });

  afterAll(async () => {
    await Promise.all([closeServer(mainServer), closeServer(rateLimitServer)]);
  });

  it("GET /health returns 200 { ok: true }", async () => {
    const res = await fetch(`${baseUrl}/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("returns 401 when accessing /api/projects without token or with invalid token", async () => {
    const noAuth = await fetch(`${baseUrl}/api/projects`);
    expect(noAuth.status).toBe(401);
    expect(((await noAuth.json()) as { error: string }).error).toBe(
      "UNAUTHORIZED",
    );

    const badToken = await fetch(`${baseUrl}/api/projects`, {
      headers: { authorization: "Bearer invalid.token.signature" },
    });
    expect(badToken.status).toBe(401);
    expect(((await badToken.json()) as { error: string }).error).toBe(
      "UNAUTHORIZED",
    );
  });

  it("supports owner CRUD lifecycle and blocks viewer create/delete with 403", async () => {
    const ownerToken = await login(baseUrl, {
      userId: "http-owner",
      tenantId: TENANT_A,
      role: "owner",
    });
    const viewerToken = await login(baseUrl, {
      userId: "http-viewer",
      tenantId: TENANT_A,
      role: "viewer",
    });

    // Viewer cannot create
    const viewerCreate = await fetch(`${baseUrl}/api/projects`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${viewerToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Viewer Denied" }),
    });
    expect(viewerCreate.status).toBe(403);

    // Owner creates project
    const createRes = await fetch(`${baseUrl}/api/projects`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${ownerToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "HTTP Contract Project" }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      project: { id: string; name: string; tenantId: string };
    };
    expect(created.project.name).toBe("HTTP Contract Project");
    expect(created.project.tenantId).toBe(TENANT_A);

    // Owner lists projects
    const listRes = await fetch(`${baseUrl}/api/projects`, {
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(listRes.status).toBe(200);
    const listed = (await listRes.json()) as {
      projects: Array<{ id: string }>;
    };
    expect(listed.projects.some((p) => p.id === created.project.id)).toBe(true);

    // Owner gets single project by ID
    const getRes = await fetch(`${baseUrl}/api/projects/${created.project.id}`, {
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(getRes.status).toBe(200);
    const fetched = (await getRes.json()) as { project: { id: string } };
    expect(fetched.project.id).toBe(created.project.id);

    // Viewer cannot delete
    const viewerDelete = await fetch(
      `${baseUrl}/api/projects/${created.project.id}`,
      {
        method: "DELETE",
        headers: { authorization: `Bearer ${viewerToken}` },
      },
    );
    expect(viewerDelete.status).toBe(403);

    // Owner deletes project
    const deleteRes = await fetch(
      `${baseUrl}/api/projects/${created.project.id}`,
      {
        method: "DELETE",
        headers: { authorization: `Bearer ${ownerToken}` },
      },
    );
    expect(deleteRes.status).toBe(200);
    expect(await deleteRes.json()).toEqual({
      deleted: true,
      id: created.project.id,
    });

    // Deleted project now returns 404
    const afterDelete = await fetch(
      `${baseUrl}/api/projects/${created.project.id}`,
      {
        headers: { authorization: `Bearer ${ownerToken}` },
      },
    );
    expect(afterDelete.status).toBe(404);
  });

  it("blocks cross-tenant read, import, and delete with 404 without leaking data", async () => {
    const ownerAToken = await login(baseUrl, {
      userId: "owner-a",
      tenantId: TENANT_A,
      role: "owner",
    });
    const ownerBToken = await login(baseUrl, {
      userId: "owner-b",
      tenantId: TENANT_B,
      role: "owner",
    });

    const createRes = await fetch(`${baseUrl}/api/projects`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${ownerAToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Tenant A Confidential" }),
    });
    expect(createRes.status).toBe(201);
    const { project } = (await createRes.json()) as {
      project: { id: string };
    };

    try {
      // Tenant B list must NOT contain Tenant A's project
      const listB = await fetch(`${baseUrl}/api/projects`, {
        headers: { authorization: `Bearer ${ownerBToken}` },
      });
      expect(listB.status).toBe(200);
      const listBBody = (await listB.json()) as {
        projects: Array<{ id: string }>;
      };
      expect(listBBody.projects.some((p) => p.id === project.id)).toBe(false);

      // Tenant B GET by ID returns 404 (zero leakage)
      const getB = await fetch(`${baseUrl}/api/projects/${project.id}`, {
        headers: { authorization: `Bearer ${ownerBToken}` },
      });
      expect(getB.status).toBe(404);

      // Tenant B DELETE returns 404
      const delB = await fetch(`${baseUrl}/api/projects/${project.id}`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${ownerBToken}` },
      });
      expect(delB.status).toBe(404);

      // Tenant B IMPORT into Tenant A's project returns 404
      const impB = await fetch(
        `${baseUrl}/api/projects/${project.id}/imports`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${ownerBToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            sourceUrl: "https://example.com/cross",
            title: "Cross",
            capturedAt: "2026-12-09T00:00:00.000Z",
            html: "<p>Cross</p>",
          }),
        },
      );
      expect(impB.status).toBe(404);
    } finally {
      await fetch(`${baseUrl}/api/projects/${project.id}`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${ownerAToken}` },
      });
    }
  });

  it("sanitizes XSS vectors on Extension import and rejects oversized payloads with 413", async () => {
    const ownerToken = await login(baseUrl, {
      userId: "xss-owner",
      tenantId: TENANT_A,
      role: "owner",
    });

    const createRes = await fetch(`${baseUrl}/api/projects`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${ownerToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Import Target" }),
    });
    expect(createRes.status).toBe(201);
    const { project } = (await createRes.json()) as {
      project: { id: string };
    };

    try {
      const importRes = await fetch(
        `${baseUrl}/api/projects/${project.id}/imports`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${ownerToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            sourceUrl: "https://example.com/landing",
            title: "XSS Capture",
            capturedAt: "2026-12-09T00:00:00.000Z",
            html: '<div onclick="evil()"><script>alert(1)</script><img src="x" onerror="boom()" /><a href="javascript:alert(2)">Click</a><p>Clean Content</p></div>',
          }),
        },
      );
      expect(importRes.status).toBe(201);
      const body = (await importRes.json()) as {
        document: { nodes: Array<{ html?: string }> };
      };
      const html = body.document.nodes[0]?.html ?? "";
      expect(html).toContain("Clean Content");
      expect(html).not.toContain("<script");
      expect(html).not.toContain("onclick");
      expect(html).not.toContain("onerror");
      expect(html).not.toContain("javascript:");

      // Oversized payload (> 512 bytes) -> 413
      const hugeRes = await fetch(
        `${baseUrl}/api/projects/${project.id}/imports`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${ownerToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            sourceUrl: "https://example.com/huge",
            title: "Too Big",
            capturedAt: "2026-12-09T00:00:00.000Z",
            html: `<p>${"A".repeat(700)}</p>`,
          }),
        },
      );
      expect(hugeRes.status).toBe(413);
      expect(((await hugeRes.json()) as { error: string }).error).toBe(
        "IMPORT_PAYLOAD_TOO_LARGE",
      );
    } finally {
      await fetch(`${baseUrl}/api/projects/${project.id}`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${ownerToken}` },
      });
    }
  });

  it("enforces free-tier project count limit (403) and rate limit (429)", async () => {
    const ownerToken = await login(baseUrl, {
      userId: "quota-owner",
      tenantId: TENANT_B,
      role: "owner",
    });

    const createdIds: string[] = [];
    try {
      for (const name of ["Quota 1", "Quota 2"]) {
        const res = await fetch(`${baseUrl}/api/projects`, {
          method: "POST",
          headers: {
            authorization: `Bearer ${ownerToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ name }),
        });
        expect(res.status).toBe(201);
        const data = (await res.json()) as { project: { id: string } };
        createdIds.push(data.project.id);
      }

      // 3rd project exceeds maxProjectsPerTenant = 2 -> 403
      const overQuota = await fetch(`${baseUrl}/api/projects`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${ownerToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ name: "Quota 3 Blocked" }),
      });
      expect(overQuota.status).toBe(403);
      expect(((await overQuota.json()) as { error: string }).error).toBe(
        "PROJECT_LIMIT_EXCEEDED",
      );
    } finally {
      for (const id of createdIds) {
        await fetch(`${baseUrl}/api/projects/${id}`, {
          method: "DELETE",
          headers: { authorization: `Bearer ${ownerToken}` },
        });
      }
    }

    // Verify dedicated rate-limited server returns 429 on 4th request
    const rlToken = await login(rateLimitBaseUrl, {
      userId: "rl-user",
      tenantId: TENANT_A,
      role: "owner",
    });
    for (let i = 0; i < 3; i++) {
      const okRes = await fetch(`${rateLimitBaseUrl}/api/projects`, {
        headers: { authorization: `Bearer ${rlToken}` },
      });
      expect(okRes.status).toBe(200);
    }
    const blockedRes = await fetch(`${rateLimitBaseUrl}/api/projects`, {
      headers: { authorization: `Bearer ${rlToken}` },
    });
    expect(blockedRes.status).toBe(429);
    expect(blockedRes.headers.get("retry-after")).toBeTruthy();
    expect(((await blockedRes.json()) as { error: string }).error).toBe(
      "RATE_LIMIT_EXCEEDED",
    );
  });

  it("returns 501 Not Implemented for all /api/billing/* GET and POST routes", async () => {
    for (const [method, route] of [
      ["GET", "/api/billing"],
      ["GET", "/api/billing/plans"],
      ["POST", "/api/billing/checkout"],
      ["POST", "/api/billing/webhook"],
    ] as const) {
      const res = await fetch(`${baseUrl}${route}`, { method });
      expect(res.status).toBe(501);
      expect(((await res.json()) as { error: string }).error).toBe(
        "BILLING_DISABLED",
      );
    }
  });
});
