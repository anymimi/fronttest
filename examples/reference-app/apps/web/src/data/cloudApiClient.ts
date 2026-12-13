import type { PrototypeDocument } from "@front-test/core";
import {
  DEMO_TENANTS,
  type ProjectSummary,
  type TenantInfo,
  type UserSession,
} from "./mockCloudService";

export interface ApiAuthActor {
  userId: string;
  email?: string;
  tenantId: string;
  role: "owner" | "editor" | "viewer";
}

export interface ApiProjectRecord {
  id: string;
  tenantId: string;
  name: string;
  document: PrototypeDocument;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export class CloudApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "CloudApiError";
    this.status = status;
    this.code = code;
  }
}

const TENANT_UUID_MAP: Record<string, string> = {
  "tenant-alpha": "11111111-1111-4111-8111-111111111111",
  "tenant-beta": "22222222-2222-4222-8222-222222222222",
};

function toApiTenantUuid(tenantId: string): string {
  return TENANT_UUID_MAP[tenantId] ?? tenantId;
}

function toProjectSummary(record: ApiProjectRecord): ProjectSummary {
  return {
    id: record.id,
    tenantId: record.tenantId,
    title: record.name,
    updatedAt: record.updatedAt,
    nodeCount: record.document.nodes.length,
    sourceUrl: record.document.sourceUrl,
  };
}

export function getApiBaseUrl(): string | null {
  const raw = import.meta.env.VITE_API_BASE_URL;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().replace(/\/+$/, "");
  return trimmed.length > 0 ? trimmed : null;
}

export function isRemoteApiEnabled(): boolean {
  return getApiBaseUrl() !== null;
}

export class CloudApiClient {
  private token: string | null = null;

  constructor(private readonly baseUrl: string) {}

  setToken(token: string | null): void {
    this.token = token;
  }

  getToken(): string | null {
    return this.token;
  }

  clearSession(): void {
    this.token = null;
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
  ): Promise<T> {
    const headers = new Headers(init.headers);
    if (!headers.has("content-type") && init.body !== undefined) {
      headers.set("content-type", "application/json");
    }
    if (this.token) {
      headers.set("authorization", `Bearer ${this.token}`);
    }

    const response = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers,
    });

    const data = (await response.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;

    if (!response.ok) {
      const code =
        typeof data.error === "string" ? data.error : "HTTP_ERROR";
      const message =
        typeof data.message === "string"
          ? data.message
          : `Request failed with status ${response.status}`;
      throw new CloudApiError(response.status, code, message);
    }

    return data as T;
  }

  async health(): Promise<{ ok: boolean }> {
    return this.request<{ ok: boolean }>("/health", { method: "GET" });
  }

  async login(input: {
    email: string;
    tenantId?: string;
    role?: TenantInfo["role"];
  }): Promise<{ token: string; actor: ApiAuthActor; session: UserSession }> {
    const trimmedEmail = input.email.trim();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      throw new CloudApiError(
        400,
        "INVALID_EMAIL",
        "Please enter a valid email address.",
      );
    }
    const displayName = trimmedEmail.split("@")[0] ?? "user";
    const defaultTenant = input.tenantId ?? DEMO_TENANTS[0]?.id ?? "tenant-alpha";

    const result = await this.request<{ token: string; actor: ApiAuthActor }>(
      "/api/auth/login",
      {
        method: "POST",
        body: JSON.stringify({
          userId: displayName,
          email: trimmedEmail,
          tenantId: toApiTenantUuid(defaultTenant),
          role: input.role ?? "owner",
        }),
      },
    );
    this.token = result.token;

    return {
      ...result,
      session: {
        email: trimmedEmail,
        displayName,
        tenants: DEMO_TENANTS,
      },
    };
  }

  async switchTenant(
    tenantId: string,
    role?: TenantInfo["role"],
  ): Promise<{ token: string; actor: ApiAuthActor }> {
    const result = await this.request<{ token: string; actor: ApiAuthActor }>(
      "/api/auth/switch-tenant",
      {
        method: "POST",
        body: JSON.stringify({
          tenantId: toApiTenantUuid(tenantId),
          ...(role ? { role } : {}),
        }),
      },
    );
    this.token = result.token;
    return result;
  }

  async listProjects(): Promise<{
    projects: ProjectSummary[];
    documents: PrototypeDocument[];
  }> {
    const result = await this.request<{
      tenantId: string;
      projects: ApiProjectRecord[];
    }>("/api/projects", { method: "GET" });

    return {
      projects: result.projects.map(toProjectSummary),
      documents: result.projects.map((record) => ({
        ...record.document,
        id: record.id,
        title: record.name,
      })),
    };
  }

  async createProject(
    name: string,
    document?: PrototypeDocument,
  ): Promise<{ summary: ProjectSummary; document: PrototypeDocument }> {
    const result = await this.request<{ project: ApiProjectRecord }>(
      "/api/projects",
      {
        method: "POST",
        body: JSON.stringify({
          name,
          ...(document ? { document } : {}),
        }),
      },
    );

    return {
      summary: toProjectSummary(result.project),
      document: {
        ...result.project.document,
        id: result.project.id,
        title: result.project.name,
      },
    };
  }

  async deleteProject(
    projectId: string,
  ): Promise<{ deleted: boolean; id: string }> {
    return this.request<{ deleted: boolean; id: string }>(
      `/api/projects/${encodeURIComponent(projectId)}`,
      { method: "DELETE" },
    );
  }

  async importCapture(
    projectId: string,
    rawJson: string,
  ): Promise<{ document: PrototypeDocument }> {
    const result = await this.request<{ document: PrototypeDocument }>(
      `/api/projects/${encodeURIComponent(projectId)}/imports`,
      {
        method: "POST",
        body: rawJson,
      },
    );
    return {
      document: {
        ...result.document,
        id: projectId,
      },
    };
  }
}

let sharedClient: CloudApiClient | null = null;

export function getCloudApiClient(): CloudApiClient | null {
  const baseUrl = getApiBaseUrl();
  if (!baseUrl) {
    return null;
  }
  if (!sharedClient) {
    sharedClient = new CloudApiClient(baseUrl);
  }
  return sharedClient;
}
