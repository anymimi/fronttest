import {
  createHmac,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { Pool } from "pg";
import { z } from "zod";
import {
  PROTOTYPE_SCHEMA_VERSION,
  parseExtensionCapture,
  parsePrototypeDocument,
  type PrototypeDocument,
} from "@front-test/core";
import {
  ForbiddenError,
  asProjectImportSubject,
  asProjectSubject,
  assertCan,
  type AuthActor,
  type TenantRole,
} from "./auth/abilities.js";
import { withTenantTransaction } from "./db/tenantPool.js";
import {
  DEFAULT_FREE_TIER_LIMITS,
  FreeTierLimitError,
  SlidingWindowRateLimiter,
  assertImportPayloadSize,
  assertProjectQuota,
  type FreeTierLimits,
} from "./limits/freeTier.js";

export interface ProjectRecord {
  id: string;
  tenantId: string;
  name: string;
  document: PrototypeDocument;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectImportRecord {
  id: string;
  tenantId: string;
  projectId: string;
  sourceUrl: string;
  payloadBytes: number;
  sanitizedDocument: PrototypeDocument;
  importedBy: string;
  createdAt: string;
}

export interface ProjectRepository {
  listProjects(tenantId: string): Promise<ProjectRecord[]>;
  countProjects(tenantId: string): Promise<number>;
  getProject(tenantId: string, projectId: string): Promise<ProjectRecord | null>;
  createProject(input: {
    tenantId: string;
    name: string;
    document: PrototypeDocument;
    createdBy: string;
  }): Promise<ProjectRecord>;
  deleteProject(tenantId: string, projectId: string): Promise<boolean>;
  recordImport(input: {
    tenantId: string;
    projectId: string;
    sourceUrl: string;
    payloadBytes: number;
    sanitizedDocument: PrototypeDocument;
    importedBy: string;
  }): Promise<ProjectImportRecord>;
}

export class InMemoryProjectRepository implements ProjectRepository {
  private readonly projects = new Map<string, ProjectRecord>();
  private readonly imports = new Map<string, ProjectImportRecord>();

  async listProjects(tenantId: string): Promise<ProjectRecord[]> {
    return Array.from(this.projects.values()).filter(
      (project) => project.tenantId === tenantId,
    );
  }

  async countProjects(tenantId: string): Promise<number> {
    return (await this.listProjects(tenantId)).length;
  }

  async getProject(
    tenantId: string,
    projectId: string,
  ): Promise<ProjectRecord | null> {
    const record = this.projects.get(projectId);
    if (!record || record.tenantId !== tenantId) {
      return null;
    }
    return record;
  }

  async createProject(input: {
    tenantId: string;
    name: string;
    document: PrototypeDocument;
    createdBy: string;
  }): Promise<ProjectRecord> {
    const now = new Date().toISOString();
    const record: ProjectRecord = {
      id: randomUUID(),
      tenantId: input.tenantId,
      name: input.name,
      document: input.document,
      createdBy: input.createdBy,
      createdAt: now,
      updatedAt: now,
    };
    this.projects.set(record.id, record);
    return record;
  }

  async deleteProject(tenantId: string, projectId: string): Promise<boolean> {
    const existing = this.projects.get(projectId);
    if (!existing || existing.tenantId !== tenantId) {
      return false;
    }
    this.projects.delete(projectId);
    return true;
  }

  async recordImport(input: {
    tenantId: string;
    projectId: string;
    sourceUrl: string;
    payloadBytes: number;
    sanitizedDocument: PrototypeDocument;
    importedBy: string;
  }): Promise<ProjectImportRecord> {
    const project = await this.getProject(input.tenantId, input.projectId);
    if (!project) {
      throw new NotFoundError(`Project "${input.projectId}" not found.`);
    }

    const now = new Date().toISOString();
    const record: ProjectImportRecord = {
      id: randomUUID(),
      tenantId: input.tenantId,
      projectId: input.projectId,
      sourceUrl: input.sourceUrl,
      payloadBytes: input.payloadBytes,
      sanitizedDocument: input.sanitizedDocument,
      importedBy: input.importedBy,
      createdAt: now,
    };

    this.imports.set(record.id, record);
    this.projects.set(project.id, {
      ...project,
      document: input.sanitizedDocument,
      updatedAt: now,
    });
    return record;
  }
}

export class PgProjectRepository implements ProjectRepository {
  constructor(private readonly pool: Pool) {}

  async listProjects(tenantId: string): Promise<ProjectRecord[]> {
    return withTenantTransaction(this.pool, tenantId, async (client) => {
      const res = await client.query<{
        id: string;
        tenant_id: string;
        name: string;
        document_json: PrototypeDocument;
        created_by: string;
        created_at: Date;
        updated_at: Date;
      }>(
        `SELECT id, tenant_id, name, document_json, created_by, created_at, updated_at
         FROM projects
         ORDER BY created_at DESC`,
      );
      return res.rows.map((row) => ({
        id: row.id,
        tenantId: row.tenant_id,
        name: row.name,
        document: row.document_json,
        createdBy: row.created_by,
        createdAt: row.created_at.toISOString(),
        updatedAt: row.updated_at.toISOString(),
      }));
    });
  }

  async countProjects(tenantId: string): Promise<number> {
    return withTenantTransaction(this.pool, tenantId, async (client) => {
      const res = await client.query<{ count: string }>(
        "SELECT COUNT(*)::text AS count FROM projects",
      );
      return Number(res.rows[0]?.count ?? "0");
    });
  }

  async getProject(
    tenantId: string,
    projectId: string,
  ): Promise<ProjectRecord | null> {
    return withTenantTransaction(this.pool, tenantId, async (client) => {
      const res = await client.query<{
        id: string;
        tenant_id: string;
        name: string;
        document_json: PrototypeDocument;
        created_by: string;
        created_at: Date;
        updated_at: Date;
      }>(
        `SELECT id, tenant_id, name, document_json, created_by, created_at, updated_at
         FROM projects
         WHERE id = $1`,
        [projectId],
      );
      const row = res.rows[0];
      if (!row) {
        return null;
      }
      return {
        id: row.id,
        tenantId: row.tenant_id,
        name: row.name,
        document: row.document_json,
        createdBy: row.created_by,
        createdAt: row.created_at.toISOString(),
        updatedAt: row.updated_at.toISOString(),
      };
    });
  }

  async createProject(input: {
    tenantId: string;
    name: string;
    document: PrototypeDocument;
    createdBy: string;
  }): Promise<ProjectRecord> {
    return withTenantTransaction(this.pool, input.tenantId, async (client) => {
      const res = await client.query<{
        id: string;
        tenant_id: string;
        name: string;
        document_json: PrototypeDocument;
        created_by: string;
        created_at: Date;
        updated_at: Date;
      }>(
        `INSERT INTO projects (tenant_id, name, document_json, created_by)
         VALUES ($1, $2, $3::jsonb, $4)
         RETURNING id, tenant_id, name, document_json, created_by, created_at, updated_at`,
        [
          input.tenantId,
          input.name,
          JSON.stringify(input.document),
          input.createdBy,
        ],
      );
      const row = res.rows[0];
      if (!row) {
        throw new Error("Failed to insert project row.");
      }
      return {
        id: row.id,
        tenantId: row.tenant_id,
        name: row.name,
        document: row.document_json,
        createdBy: row.created_by,
        createdAt: row.created_at.toISOString(),
        updatedAt: row.updated_at.toISOString(),
      };
    });
  }

  async deleteProject(tenantId: string, projectId: string): Promise<boolean> {
    return withTenantTransaction(this.pool, tenantId, async (client) => {
      const res = await client.query("DELETE FROM projects WHERE id = $1", [
        projectId,
      ]);
      return (res.rowCount ?? 0) > 0;
    });
  }

  async recordImport(input: {
    tenantId: string;
    projectId: string;
    sourceUrl: string;
    payloadBytes: number;
    sanitizedDocument: PrototypeDocument;
    importedBy: string;
  }): Promise<ProjectImportRecord> {
    return withTenantTransaction(this.pool, input.tenantId, async (client) => {
      const existing = await client.query<{ id: string }>(
        "SELECT id FROM projects WHERE id = $1",
        [input.projectId],
      );
      if (existing.rowCount === 0) {
        throw new NotFoundError(`Project "${input.projectId}" not found.`);
      }

      const res = await client.query<{
        id: string;
        tenant_id: string;
        project_id: string;
        source_url: string;
        payload_bytes: number;
        sanitized_document: PrototypeDocument;
        imported_by: string;
        created_at: Date;
      }>(
        `INSERT INTO project_imports (
           tenant_id, project_id, source_url, payload_bytes, sanitized_document, imported_by
         )
         VALUES ($1, $2, $3, $4, $5::jsonb, $6)
         RETURNING id, tenant_id, project_id, source_url, payload_bytes, sanitized_document, imported_by, created_at`,
        [
          input.tenantId,
          input.projectId,
          input.sourceUrl,
          input.payloadBytes,
          JSON.stringify(input.sanitizedDocument),
          input.importedBy,
        ],
      );

      await client.query(
        `UPDATE projects
         SET document_json = $1::jsonb, updated_at = NOW()
         WHERE id = $2`,
        [JSON.stringify(input.sanitizedDocument), input.projectId],
      );

      const row = res.rows[0];
      if (!row) {
        throw new Error("Failed to insert project_imports row.");
      }

      return {
        id: row.id,
        tenantId: row.tenant_id,
        projectId: row.project_id,
        sourceUrl: row.source_url,
        payloadBytes: row.payload_bytes,
        sanitizedDocument: row.sanitized_document,
        importedBy: row.imported_by,
        createdAt: row.created_at.toISOString(),
      };
    });
  }
}

export class UnauthorizedError extends Error {
  readonly statusCode = 401;
  readonly code = "UNAUTHORIZED";

  constructor(message = "Authentication required.") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

export class NotFoundError extends Error {
  readonly statusCode = 404;
  readonly code = "NOT_FOUND";

  constructor(message = "Resource not found.") {
    super(message);
    this.name = "NotFoundError";
  }
}

export class BadRequestError extends Error {
  readonly statusCode = 400;
  readonly code = "BAD_REQUEST";

  constructor(message: string) {
    super(message);
    this.name = "BadRequestError";
  }
}

const RoleSchema = z.enum(["owner", "editor", "viewer"]);

const LoginRequestSchema = z.object({
  userId: z.string().min(1),
  email: z.string().email().optional(),
  tenantId: z.string().uuid(),
  role: RoleSchema.default("owner"),
});

const SwitchTenantRequestSchema = z.object({
  tenantId: z.string().uuid(),
  role: RoleSchema.optional(),
});

const CreateProjectRequestSchema = z.object({
  name: z.string().min(1).max(120),
  document: z.unknown().optional(),
});

export function signAuthToken(actor: AuthActor, secret: string): string {
  const payload = Buffer.from(JSON.stringify(actor), "utf8").toString(
    "base64url",
  );
  const sig = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyAuthToken(token: string, secret: string): AuthActor {
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new UnauthorizedError("Malformed authorization token.");
  }
  const [payload, providedSig] = parts;
  const expectedSig = createHmac("sha256", secret)
    .update(payload)
    .digest("base64url");

  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (
    providedBuf.length !== expectedBuf.length ||
    !timingSafeEqual(providedBuf, expectedBuf)
  ) {
    throw new UnauthorizedError("Invalid authorization token signature.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    throw new UnauthorizedError("Invalid token payload.");
  }

  const checked = LoginRequestSchema.safeParse(parsed);
  if (!checked.success) {
    throw new UnauthorizedError("Invalid token claims.");
  }

  return checked.data;
}

export interface ApiServerOptions {
  repository?: ProjectRepository;
  limits?: Partial<FreeTierLimits>;
  rateLimiter?: SlidingWindowRateLimiter;
  tokenSecret?: string;
  /** Billing routes are disabled by default (501 Not Implemented) during the free tier. */
  billingEnabled?: boolean;
}

async function readBodyBuffer(
  req: IncomingMessage,
  maxBytes: number,
  onLimitExceeded: (bytes: number) => Error,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.byteLength;
    if (total > maxBytes) {
      throw onLimitExceeded(total);
    }
    chunks.push(buf);
  }

  return Buffer.concat(chunks);
}

function parseJsonBody(raw: Buffer): unknown {
  if (raw.byteLength === 0) {
    return {};
  }
  try {
    return JSON.parse(raw.toString("utf8"));
  } catch {
    throw new BadRequestError("Request body must be valid JSON.");
  }
}

function sendJson(
  res: ServerResponse,
  statusCode: number,
  payload: unknown,
  extraHeaders: Record<string, string> = {},
): void {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "content-length": String(Buffer.byteLength(body, "utf8")),
    ...extraHeaders,
  });
  res.end(body);
}

function extractActor(req: IncomingMessage, secret: string): AuthActor {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    throw new UnauthorizedError("Missing Bearer authorization header.");
  }
  return verifyAuthToken(header.slice("Bearer ".length).trim(), secret);
}

function createEmptyDocument(title: string): PrototypeDocument {
  return {
    schemaVersion: PROTOTYPE_SCHEMA_VERSION,
    id: `doc-${randomUUID()}`,
    title,
    viewport: { width: 1280, height: 800 },
    nodes: [],
    updatedAt: new Date().toISOString(),
  };
}

export function createApiServer(options: ApiServerOptions = {}): Server {
  const repository = options.repository ?? new InMemoryProjectRepository();
  const limits: FreeTierLimits = {
    ...DEFAULT_FREE_TIER_LIMITS,
    ...options.limits,
  };
  const rateLimiter =
    options.rateLimiter ??
    new SlidingWindowRateLimiter({
      maxRequests: limits.rateLimitMaxRequests,
      windowMs: limits.rateLimitWindowMs,
    });
  const tokenSecret =
    options.tokenSecret ??
    process.env.API_TOKEN_SECRET ??
    "local-dev-ephemeral-secret";
  const billingEnabled = options.billingEnabled ?? false;

  return createServer(async (req, res) => {
    try {
      const method = (req.method ?? "GET").toUpperCase();
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const pathname = url.pathname;

      if (method === "GET" && pathname === "/health") {
        sendJson(res, 200, { ok: true });
        return;
      }

      // Billing skeleton routes: strictly disabled by default during free tier
      if (pathname === "/api/billing" || pathname.startsWith("/api/billing/")) {
        if (!billingEnabled) {
          sendJson(res, 501, {
            error: "BILLING_DISABLED",
            message: "Billing routes are disabled during the free tier phase.",
          });
          return;
        }
      }

      // Apply free-tier rate limiter on /api/*
      if (pathname.startsWith("/api/")) {
        const authHeader = req.headers.authorization;
        let rateKey = req.socket.remoteAddress ?? "anonymous";
        if (authHeader?.startsWith("Bearer ")) {
          try {
            const actor = verifyAuthToken(
              authHeader.slice("Bearer ".length).trim(),
              tokenSecret,
            );
            rateKey = `${actor.tenantId}:${actor.userId}`;
          } catch {
            // Fall back to IP-based key for invalid tokens
          }
        }
        rateLimiter.consume(rateKey);
      }

      // POST /api/auth/login
      if (method === "POST" && pathname === "/api/auth/login") {
        const raw = await readBodyBuffer(req, 64 * 1024, () => {
          return new BadRequestError("Login payload too large.");
        });
        const body = LoginRequestSchema.parse(parseJsonBody(raw));
        const actor: AuthActor = {
          userId: body.userId,
          email: body.email,
          tenantId: body.tenantId,
          role: body.role as TenantRole,
        };
        const token = signAuthToken(actor, tokenSecret);
        sendJson(res, 200, { token, actor });
        return;
      }

      // POST /api/auth/switch-tenant
      if (method === "POST" && pathname === "/api/auth/switch-tenant") {
        const current = extractActor(req, tokenSecret);
        const raw = await readBodyBuffer(req, 64 * 1024, () => {
          return new BadRequestError("Switch-tenant payload too large.");
        });
        const body = SwitchTenantRequestSchema.parse(parseJsonBody(raw));
        const nextActor: AuthActor = {
          userId: current.userId,
          email: current.email,
          tenantId: body.tenantId,
          role: body.role ?? current.role,
        };
        const token = signAuthToken(nextActor, tokenSecret);
        sendJson(res, 200, { token, actor: nextActor });
        return;
      }

      // GET /api/projects
      if (method === "GET" && pathname === "/api/projects") {
        const actor = extractActor(req, tokenSecret);
        assertCan(actor, "read", asProjectSubject({ tenantId: actor.tenantId }));
        const projects = await repository.listProjects(actor.tenantId);
        sendJson(res, 200, { tenantId: actor.tenantId, projects });
        return;
      }

      // POST /api/projects
      if (method === "POST" && pathname === "/api/projects") {
        const actor = extractActor(req, tokenSecret);
        assertCan(
          actor,
          "create",
          asProjectSubject({ tenantId: actor.tenantId }),
        );
        const raw = await readBodyBuffer(
          req,
          limits.maxImportPayloadBytes,
          (bytes) =>
            new FreeTierLimitError(
              "IMPORT_PAYLOAD_TOO_LARGE",
              413,
              `Project payload (${bytes} bytes) exceeds free tier limit of ${limits.maxImportPayloadBytes} bytes.`,
            ),
        );
        const body = CreateProjectRequestSchema.parse(parseJsonBody(raw));
        const existingCount = await repository.countProjects(actor.tenantId);
        assertProjectQuota(existingCount, limits);

        const document =
          body.document !== undefined
            ? parsePrototypeDocument(body.document)
            : createEmptyDocument(body.name);

        const project = await repository.createProject({
          tenantId: actor.tenantId,
          name: body.name,
          document,
          createdBy: actor.userId,
        });
        sendJson(res, 201, { project });
        return;
      }

      // GET /api/projects/:id
      const getProjectMatch = pathname.match(/^\/api\/projects\/([^/]+)$/);
      if (method === "GET" && getProjectMatch?.[1]) {
        const actor = extractActor(req, tokenSecret);
        const projectId = decodeURIComponent(getProjectMatch[1]);
        assertCan(
          actor,
          "read",
          asProjectSubject({ id: projectId, tenantId: actor.tenantId }),
        );
        const project = await repository.getProject(actor.tenantId, projectId);
        if (!project) {
          throw new NotFoundError(`Project "${projectId}" not found.`);
        }
        sendJson(res, 200, { project });
        return;
      }

      // DELETE /api/projects/:id
      const deleteMatch = pathname.match(/^\/api\/projects\/([^/]+)$/);
      if (method === "DELETE" && deleteMatch?.[1]) {
        const actor = extractActor(req, tokenSecret);
        const projectId = decodeURIComponent(deleteMatch[1]);
        assertCan(
          actor,
          "delete",
          asProjectSubject({ id: projectId, tenantId: actor.tenantId }),
        );
        const deleted = await repository.deleteProject(
          actor.tenantId,
          projectId,
        );
        if (!deleted) {
          throw new NotFoundError(`Project "${projectId}" not found.`);
        }
        sendJson(res, 200, { deleted: true, id: projectId });
        return;
      }

      // POST /api/projects/:id/imports
      const importMatch = pathname.match(/^\/api\/projects\/([^/]+)\/imports$/);
      if (method === "POST" && importMatch?.[1]) {
        const actor = extractActor(req, tokenSecret);
        const projectId = decodeURIComponent(importMatch[1]);
        assertCan(
          actor,
          "import",
          asProjectImportSubject({ projectId, tenantId: actor.tenantId }),
        );

        const raw = await readBodyBuffer(
          req,
          limits.maxImportPayloadBytes,
          (bytes) =>
            new FreeTierLimitError(
              "IMPORT_PAYLOAD_TOO_LARGE",
              413,
              `HTML capture import payload (${bytes} bytes) exceeds free tier limit of ${limits.maxImportPayloadBytes} bytes.`,
            ),
        );
        const payloadBytes = assertImportPayloadSize(raw, limits);
        const parsedJson = parseJsonBody(raw);

        // Enforce @front-test/core Zod validation + DOMPurify HTML/CSS sanitization
        const sanitizedDocument = parseExtensionCapture(parsedJson);

        const importRecord = await repository.recordImport({
          tenantId: actor.tenantId,
          projectId,
          sourceUrl: sanitizedDocument.sourceUrl ?? "https://unknown.invalid",
          payloadBytes,
          sanitizedDocument,
          importedBy: actor.userId,
        });

        sendJson(res, 201, {
          importRecord,
          document: sanitizedDocument,
        });
        return;
      }

      throw new NotFoundError(`Route ${method} ${pathname} not found.`);
    } catch (error) {
      if (error instanceof FreeTierLimitError) {
        const headers: Record<string, string> = {};
        if (error.retryAfterSec !== undefined) {
          headers["retry-after"] = String(error.retryAfterSec);
        }
        sendJson(
          res,
          error.statusCode,
          { error: error.code, message: error.message },
          headers,
        );
        return;
      }

      if (
        error instanceof ForbiddenError ||
        error instanceof UnauthorizedError ||
        error instanceof NotFoundError ||
        error instanceof BadRequestError
      ) {
        sendJson(res, error.statusCode, {
          error: error.code,
          message: error.message,
        });
        return;
      }

      if (error instanceof z.ZodError) {
        sendJson(res, 400, {
          error: "VALIDATION_ERROR",
          message: "Input failed schema validation.",
          issues: error.issues,
        });
        return;
      }

      sendJson(res, 500, {
        error: "INTERNAL_SERVER_ERROR",
        message:
          error instanceof Error ? error.message : "Unexpected server error.",
      });
    }
  });
}
