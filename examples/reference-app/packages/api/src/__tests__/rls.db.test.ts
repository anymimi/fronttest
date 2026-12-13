import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Pool } from "pg";
import {
  PROTOTYPE_SCHEMA_VERSION,
  parseExtensionCapture,
  type PrototypeDocument,
} from "@front-test/core";
import {
  ForbiddenError,
  asProjectImportSubject,
  asProjectSubject,
  assertCan,
  type AuthActor,
} from "../auth/abilities.js";
import {
  createTenantPool,
  withNoTenantContext,
  withTenantTransaction,
} from "../db/tenantPool.js";
import {
  FreeTierLimitError,
  assertImportPayloadSize,
  assertProjectQuota,
} from "../limits/freeTier.js";
import { PgProjectRepository } from "../server.js";

const APP_DB_URL =
  process.env.DATABASE_URL ??
  "postgresql://app_user:app_user_test_password@127.0.0.1:5433/front_test";
const ADMIN_DB_URL =
  process.env.ADMIN_DATABASE_URL ??
  "postgresql://postgres:postgres_test_password@127.0.0.1:5433/front_test";

const TENANT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TENANT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function makeSampleDoc(id: string, title: string): PrototypeDocument {
  return {
    schemaVersion: PROTOTYPE_SCHEMA_VERSION,
    id,
    title,
    viewport: { width: 1280, height: 800 },
    nodes: [],
    updatedAt: "2026-12-08T00:00:00.000Z",
  };
}

describe("PostgreSQL RLS real-DB anti-false-green integration tests", () => {
  let adminPool: Pool;
  let appPool: Pool;

  beforeAll(async () => {
    adminPool = new Pool({ connectionString: ADMIN_DB_URL, max: 2 });
    appPool = createTenantPool(APP_DB_URL, { max: 4 });
    await adminPool.query("SELECT 1");
    await appPool.query("SELECT 1");
  });

  beforeEach(async () => {
    // Clean reset via superuser admin connection before every test
    await adminPool.query(
      "TRUNCATE TABLE project_imports, projects, tenants RESTART IDENTITY CASCADE",
    );
    await adminPool.query(
      `INSERT INTO tenants (id, slug, name, plan)
       VALUES ($1, 'tenant-a', 'Tenant A', 'free'),
              ($2, 'tenant-b', 'Tenant B', 'free')`,
      [TENANT_A, TENANT_B],
    );
  });

  afterAll(async () => {
    await appPool?.end();
    await adminPool?.end();
  });

  it("connects as non-superuser app_user without BYPASSRLS and enforces FORCE ROW LEVEL SECURITY", async () => {
    const roleCheck = await withNoTenantContext(appPool, async (client) => {
      const res = await client.query<{
        current_user: string;
        rolsuper: boolean;
        rolbypassrls: boolean;
      }>(
        `SELECT current_user, r.rolsuper, r.rolbypassrls
         FROM pg_roles r
         WHERE r.rolname = current_user`,
      );
      return res.rows[0];
    });

    expect(roleCheck?.current_user).toBe("app_user");
    expect(roleCheck?.rolsuper).toBe(false);
    expect(roleCheck?.rolbypassrls).toBe(false);

    const rlsTables = await adminPool.query<{
      relname: string;
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
    }>(
      `SELECT relname, relrowsecurity, relforcerowsecurity
       FROM pg_class
       WHERE relname IN ('tenants', 'projects', 'project_imports')
       ORDER BY relname`,
    );

    expect(rlsTables.rows).toHaveLength(3);
    for (const row of rlsTables.rows) {
      expect(row.relrowsecurity).toBe(true);
      expect(row.relforcerowsecurity).toBe(true);
    }
  });

  it("fails closed when app.current_tenant_id is unset or empty (0 rows on SELECT, 42501 on INSERT)", async () => {
    await withTenantTransaction(appPool, TENANT_A, async (client) => {
      await client.query(
        `INSERT INTO projects (tenant_id, name, document_json, created_by)
         VALUES ($1, 'Seed A', $2::jsonb, 'u-a')`,
        [TENANT_A, JSON.stringify(makeSampleDoc("d1", "Seed A"))],
      );
    });

    // 1. Unset tenant context -> SELECT returns 0 rows
    const unsetSelect = await withNoTenantContext(appPool, async (client) => {
      const tenantsRes = await client.query("SELECT * FROM tenants");
      const projectsRes = await client.query("SELECT * FROM projects");
      const importsRes = await client.query("SELECT * FROM project_imports");
      return {
        tenants: tenantsRes.rowCount,
        projects: projectsRes.rowCount,
        imports: importsRes.rowCount,
      };
    });
    expect(unsetSelect).toEqual({ tenants: 0, projects: 0, imports: 0 });

    // 2. Unset tenant context -> INSERT must be rejected with 42501 (insufficient_privilege / RLS)
    await expect(
      withNoTenantContext(appPool, async (client) => {
        await client.query(
          `INSERT INTO projects (tenant_id, name, document_json, created_by)
           VALUES ($1, 'Sneaky Insert', '{}'::jsonb, 'u-x')`,
          [TENANT_A],
        );
      }),
    ).rejects.toMatchObject({ code: "42501" });

    // 3. Empty string tenant context -> SELECT returns 0 rows and INSERT fails with 42501
    await withNoTenantContext(appPool, async (client) => {
      await client.query("BEGIN");
      await client.query("SELECT set_config('app.current_tenant_id', '', true)");
      const sel = await client.query("SELECT * FROM projects");
      expect(sel.rowCount).toBe(0);
      await expect(
        client.query(
          `INSERT INTO projects (tenant_id, name, document_json, created_by)
           VALUES ($1, 'Empty Ctx Insert', '{}'::jsonb, 'u-x')`,
          [TENANT_A],
        ),
      ).rejects.toMatchObject({ code: "42501" });
      await client.query("ROLLBACK");
    });
  });

  it("blocks cross-tenant reads, inserts, updates, and deletes at the PostgreSQL RLS layer", async () => {
    const projectBId = await withTenantTransaction(appPool, TENANT_B, async (client) => {
      const res = await client.query<{ id: string }>(
        `INSERT INTO projects (tenant_id, name, document_json, created_by)
         VALUES ($1, 'Secret B', $2::jsonb, 'u-b')
         RETURNING id`,
        [TENANT_B, JSON.stringify(makeSampleDoc("doc-b", "Secret B"))],
      );
      return res.rows[0]!.id;
    });

    await withTenantTransaction(appPool, TENANT_A, async (client) => {
      // Cross-tenant SELECT sees 0 rows
      const sel = await client.query("SELECT * FROM projects WHERE id = $1", [
        projectBId,
      ]);
      expect(sel.rowCount).toBe(0);

      // Cross-tenant UPDATE affects 0 rows
      const upd = await client.query(
        "UPDATE projects SET name = 'Hacked' WHERE id = $1",
        [projectBId],
      );
      expect(upd.rowCount).toBe(0);

      // Cross-tenant DELETE affects 0 rows
      const del = await client.query("DELETE FROM projects WHERE id = $1", [
        projectBId,
      ]);
      expect(del.rowCount).toBe(0);

      // Cross-tenant INSERT with Tenant B's tenant_id inside Tenant A's tx fails with 42501
      await expect(
        client.query(
          `INSERT INTO projects (tenant_id, name, document_json, created_by)
           VALUES ($1, 'Forged B', '{}'::jsonb, 'u-a')`,
          [TENANT_B],
        ),
      ).rejects.toMatchObject({ code: "42501" });
    });

    // Verify Tenant B's row is completely untouched
    const verifyB = await withTenantTransaction(appPool, TENANT_B, async (client) => {
      const res = await client.query<{ name: string }>(
        "SELECT name FROM projects WHERE id = $1",
        [projectBId],
      );
      return res.rows[0]?.name;
    });
    expect(verifyB).toBe("Secret B");
  });

  it("leaves zero tenant context residue when reusing the same pooled connection (max: 1)", async () => {
    const singleConnPool = createTenantPool(APP_DB_URL, { max: 1 });
    try {
      await withTenantTransaction(singleConnPool, TENANT_A, async (client) => {
        await client.query(
          `INSERT INTO projects (tenant_id, name, document_json, created_by)
           VALUES ($1, 'Only A', '{}'::jsonb, 'u-a')`,
          [TENANT_A],
        );
      });

      await withTenantTransaction(singleConnPool, TENANT_B, async (client) => {
        await client.query(
          `INSERT INTO projects (tenant_id, name, document_json, created_by)
           VALUES ($1, 'Only B', '{}'::jsonb, 'u-b')`,
          [TENANT_B],
        );
      });

      // Acquire the exact same single physical connection without setting tenant context
      const afterReturn = await withNoTenantContext(
        singleConnPool,
        async (client) => {
          const setting = await client.query<{ val: string | null }>(
            "SELECT NULLIF(current_setting('app.current_tenant_id', true), '') AS val",
          );
          const rows = await client.query("SELECT * FROM projects");
          return {
            setting: setting.rows[0]?.val ?? null,
            visibleRows: rows.rowCount,
          };
        },
      );
      expect(afterReturn).toEqual({ setting: null, visibleRows: 0 });

      // Switch back to Tenant A on the same connection: only Tenant A visible
      const tenantARows = await withTenantTransaction(
        singleConnPool,
        TENANT_A,
        async (client) => {
          const res = await client.query<{ name: string }>(
            "SELECT name FROM projects",
          );
          return res.rows.map((r) => r.name);
        },
      );
      expect(tenantARows).toEqual(["Only A"]);

      // Switch to Tenant B on the same connection: only Tenant B visible
      const tenantBRows = await withTenantTransaction(
        singleConnPool,
        TENANT_B,
        async (client) => {
          const res = await client.query<{ name: string }>(
            "SELECT name FROM projects",
          );
          return res.rows.map((r) => r.name);
        },
      );
      expect(tenantBRows).toEqual(["Only B"]);
    } finally {
      await singleConnPool.end();
    }
  });

  it("aligns CASL role matrix with PostgreSQL RLS and enforces free-tier limits on real DB", async () => {
    const repo = new PgProjectRepository(appPool);
    const ownerA: AuthActor = { userId: "owner-a", tenantId: TENANT_A, role: "owner" };
    const editorA: AuthActor = { userId: "editor-a", tenantId: TENANT_A, role: "editor" };
    const viewerA: AuthActor = { userId: "viewer-a", tenantId: TENANT_A, role: "viewer" };
    const ownerB: AuthActor = { userId: "owner-b", tenantId: TENANT_B, role: "owner" };

    // Viewer blocked by CASL on create
    expect(() =>
      assertCan(viewerA, "create", asProjectSubject({ tenantId: TENANT_A })),
    ).toThrow(ForbiddenError);

    // Owner creates 2 projects (hitting a test quota of 2)
    const freeLimits = { maxProjectsPerTenant: 2, maxImportPayloadBytes: 512 };
    assertCan(ownerA, "create", asProjectSubject({ tenantId: TENANT_A }));
    const p1 = await repo.createProject({
      tenantId: TENANT_A,
      name: "Project 1",
      document: makeSampleDoc("p1", "Project 1"),
      createdBy: ownerA.userId,
    });
    const p2 = await repo.createProject({
      tenantId: TENANT_A,
      name: "Project 2",
      document: makeSampleDoc("p2", "Project 2"),
      createdBy: editorA.userId,
    });

    const countA = await repo.countProjects(TENANT_A);
    expect(countA).toBe(2);
    expect(() => assertProjectQuota(countA, freeLimits)).toThrow(
      FreeTierLimitError,
    );

    // Editor can import a valid, sanitized capture payload into Tenant A's project
    assertCan(
      editorA,
      "import",
      asProjectImportSubject({ projectId: p1.id, tenantId: TENANT_A }),
    );
    const rawPayload = JSON.stringify({
      sourceUrl: "https://example.com/demo",
      title: "Demo Capture",
      capturedAt: "2026-12-08T00:00:00.000Z",
      html: "<section><script>alert(1)</script><h1>Hello</h1></section>",
    });
    const bytes = assertImportPayloadSize(rawPayload, freeLimits);
    const sanitizedDoc = parseExtensionCapture(JSON.parse(rawPayload));
    const imported = await repo.recordImport({
      tenantId: TENANT_A,
      projectId: p1.id,
      sourceUrl: sanitizedDoc.sourceUrl ?? "https://example.com/demo",
      payloadBytes: bytes,
      sanitizedDocument: sanitizedDoc,
      importedBy: editorA.userId,
    });
    expect(imported.sanitizedDocument.nodes[0]?.html).not.toContain("<script");
    expect(imported.sanitizedDocument.nodes[0]?.html).toContain("Hello");

    // Oversized import rejected before hitting DB
    const hugePayload = JSON.stringify({
      sourceUrl: "https://example.com/big",
      title: "Big",
      capturedAt: "2026-12-08T00:00:00.000Z",
      html: "<div>" + "a".repeat(1000) + "</div>",
    });
    expect(() => assertImportPayloadSize(hugePayload, freeLimits)).toThrow(
      FreeTierLimitError,
    );

    // Editor blocked by CASL on delete
    expect(() =>
      assertCan(
        editorA,
        "delete",
        asProjectSubject({ id: p2.id, tenantId: TENANT_A }),
      ),
    ).toThrow(ForbiddenError);

    // Owner B cannot read or delete Tenant A's project (blocked by BOTH CASL and RLS)
    expect(() =>
      assertCan(
        ownerB,
        "read",
        asProjectSubject({ id: p1.id, tenantId: TENANT_A }),
      ),
    ).toThrow(ForbiddenError);
    expect(await repo.getProject(TENANT_B, p1.id)).toBeNull();
    expect(await repo.deleteProject(TENANT_B, p1.id)).toBe(false);

    // Owner A deletes p2 cleanly
    assertCan(
      ownerA,
      "delete",
      asProjectSubject({ id: p2.id, tenantId: TENANT_A }),
    );
    expect(await repo.deleteProject(TENANT_A, p2.id)).toBe(true);
    expect(await repo.countProjects(TENANT_A)).toBe(1);
  });
});
