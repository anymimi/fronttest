import { z, type ZodTypeAny } from "zod";
import {
  ExtensionCapturePayloadSchema,
  PrototypeDocumentSchema,
} from "@front-test/core";

export const RoleSchema = z.enum(["owner", "editor", "viewer"]);

export const AuthActorSchema = z.object({
  userId: z.string().min(1),
  email: z.string().email().optional(),
  tenantId: z.string().uuid(),
  role: RoleSchema,
});

export const LoginRequestSchema = z.object({
  userId: z.string().min(1),
  email: z.string().email().optional(),
  tenantId: z.string().uuid(),
  role: RoleSchema.default("owner"),
});

export const SwitchTenantRequestSchema = z.object({
  tenantId: z.string().uuid(),
  role: RoleSchema.optional(),
});

export const AuthTokenResponseSchema = z.object({
  token: z.string().min(1),
  actor: AuthActorSchema,
});

export const HealthResponseSchema = z.object({
  ok: z.literal(true),
});

export const OpenApiDocumentResponseSchema = z.object({
  openapi: z.literal("3.1.0"),
  info: z.object({
    title: z.string(),
    version: z.string(),
    description: z.string().optional(),
  }),
  paths: z.record(z.unknown()),
  components: z.record(z.unknown()).optional(),
});

export const CreateProjectRequestSchema = z.object({
  name: z.string().min(1).max(120),
  document: z.unknown().optional(),
});

export const ProjectRecordSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  name: z.string().min(1).max(120),
  document: PrototypeDocumentSchema,
  createdBy: z.string().min(1),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

export const ProjectListResponseSchema = z.object({
  tenantId: z.string().uuid(),
  projects: z.array(ProjectRecordSchema),
});

export const ProjectResponseSchema = z.object({
  project: ProjectRecordSchema,
});

export const DeleteProjectResponseSchema = z.object({
  deleted: z.literal(true),
  id: z.string().min(1),
});

export const ProjectImportRecordSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  projectId: z.string().min(1),
  sourceUrl: z.string().min(1),
  payloadBytes: z.number().int().min(0),
  sanitizedDocument: PrototypeDocumentSchema,
  importedBy: z.string().min(1),
  createdAt: z.string().min(1),
});

export const ProjectImportResponseSchema = z.object({
  importRecord: ProjectImportRecordSchema,
  document: PrototypeDocumentSchema,
});

export const ErrorResponseSchema = z.object({
  error: z.string().min(1),
  message: z.string().min(1),
});

export const ValidationIssueSchema = z.object({
  code: z.string(),
  path: z.array(z.union([z.string(), z.number()])),
  message: z.string(),
});

export const ValidationErrorResponseSchema = z.object({
  error: z.literal("VALIDATION_ERROR"),
  message: z.string().min(1),
  issues: z.array(ValidationIssueSchema),
});

export const BillingDisabledResponseSchema = z.object({
  error: z.literal("BILLING_DISABLED"),
  message: z.string().min(1),
});

export const API_CONTRACT_SCHEMAS = {
  Role: RoleSchema,
  AuthActor: AuthActorSchema,
  LoginRequest: LoginRequestSchema,
  SwitchTenantRequest: SwitchTenantRequestSchema,
  AuthTokenResponse: AuthTokenResponseSchema,
  HealthResponse: HealthResponseSchema,
  OpenApiDocumentResponse: OpenApiDocumentResponseSchema,
  PrototypeDocument: PrototypeDocumentSchema,
  ExtensionCapturePayload: ExtensionCapturePayloadSchema,
  CreateProjectRequest: CreateProjectRequestSchema,
  ProjectRecord: ProjectRecordSchema,
  ProjectListResponse: ProjectListResponseSchema,
  ProjectResponse: ProjectResponseSchema,
  DeleteProjectResponse: DeleteProjectResponseSchema,
  ProjectImportRecord: ProjectImportRecordSchema,
  ProjectImportResponse: ProjectImportResponseSchema,
  ErrorResponse: ErrorResponseSchema,
  ValidationIssue: ValidationIssueSchema,
  ValidationErrorResponse: ValidationErrorResponseSchema,
  BillingDisabledResponse: BillingDisabledResponseSchema,
} as const satisfies Record<string, ZodTypeAny>;

export type ApiContractSchemaName = keyof typeof API_CONTRACT_SCHEMAS;

export type HttpMethod = "get" | "post" | "put" | "patch" | "delete";

export interface PathParamContract {
  name: string;
  description: string;
  schema: ZodTypeAny;
}

export interface ResponseContract {
  description: string;
  schemaName: ApiContractSchemaName;
}

export interface RouteContract {
  path: string;
  method: HttpMethod;
  operationId: string;
  summary: string;
  description?: string;
  tags: readonly string[];
  auth: "none" | "bearer";
  pathParams?: readonly PathParamContract[];
  requestBody?: {
    description: string;
    required: boolean;
    schemaName: ApiContractSchemaName;
  };
  responses: Record<string, ResponseContract>;
}

export const API_ROUTE_CONTRACTS: readonly RouteContract[] = [
  {
    path: "/health",
    method: "get",
    operationId: "getHealth",
    summary: "Health check",
    tags: ["System"],
    auth: "none",
    responses: {
      "200": {
        description: "Service is healthy.",
        schemaName: "HealthResponse",
      },
    },
  },
  {
    path: "/openapi.json",
    method: "get",
    operationId: "getOpenApiDocument",
    summary: "Get OpenAPI 3.1 specification document",
    tags: ["System"],
    auth: "none",
    responses: {
      "200": {
        description: "OpenAPI 3.1.0 JSON specification document.",
        schemaName: "OpenApiDocumentResponse",
      },
    },
  },
  {
    path: "/api/auth/login",
    method: "post",
    operationId: "login",
    summary: "Issue a signed tenant-scoped authentication token",
    tags: ["Auth"],
    auth: "none",
    requestBody: {
      description: "Actor identity and tenant role claims.",
      required: true,
      schemaName: "LoginRequest",
    },
    responses: {
      "200": {
        description: "Signed bearer token and authenticated actor claims.",
        schemaName: "AuthTokenResponse",
      },
      "400": {
        description: "Invalid JSON or schema validation failure.",
        schemaName: "ValidationErrorResponse",
      },
      "429": {
        description: "Free-tier rate limit exceeded.",
        schemaName: "ErrorResponse",
      },
    },
  },
  {
    path: "/api/auth/switch-tenant",
    method: "post",
    operationId: "switchTenant",
    summary: "Switch active tenant context and reissue token",
    tags: ["Auth"],
    auth: "bearer",
    requestBody: {
      description: "Target tenant identifier and optional role override.",
      required: true,
      schemaName: "SwitchTenantRequest",
    },
    responses: {
      "200": {
        description: "Reissued bearer token scoped to the target tenant.",
        schemaName: "AuthTokenResponse",
      },
      "400": {
        description: "Invalid JSON or schema validation failure.",
        schemaName: "ValidationErrorResponse",
      },
      "401": {
        description: "Missing or invalid bearer token.",
        schemaName: "ErrorResponse",
      },
      "429": {
        description: "Free-tier rate limit exceeded.",
        schemaName: "ErrorResponse",
      },
    },
  },
  {
    path: "/api/projects",
    method: "get",
    operationId: "listProjects",
    summary: "List projects for the authenticated tenant",
    tags: ["Projects"],
    auth: "bearer",
    responses: {
      "200": {
        description: "Tenant project list.",
        schemaName: "ProjectListResponse",
      },
      "401": {
        description: "Missing or invalid bearer token.",
        schemaName: "ErrorResponse",
      },
      "403": {
        description: "Forbidden by tenant RBAC policy.",
        schemaName: "ErrorResponse",
      },
      "429": {
        description: "Free-tier rate limit exceeded.",
        schemaName: "ErrorResponse",
      },
    },
  },
  {
    path: "/api/projects",
    method: "post",
    operationId: "createProject",
    summary: "Create a prototype project in the authenticated tenant",
    tags: ["Projects"],
    auth: "bearer",
    requestBody: {
      description: "Project name and optional prototype document.",
      required: true,
      schemaName: "CreateProjectRequest",
    },
    responses: {
      "201": {
        description: "Created project record.",
        schemaName: "ProjectResponse",
      },
      "400": {
        description: "Invalid JSON or schema validation failure.",
        schemaName: "ValidationErrorResponse",
      },
      "401": {
        description: "Missing or invalid bearer token.",
        schemaName: "ErrorResponse",
      },
      "403": {
        description: "Forbidden by tenant RBAC policy or project quota exceeded.",
        schemaName: "ErrorResponse",
      },
      "413": {
        description: "Payload exceeds free-tier size limit.",
        schemaName: "ErrorResponse",
      },
      "429": {
        description: "Free-tier rate limit exceeded.",
        schemaName: "ErrorResponse",
      },
    },
  },
  {
    path: "/api/projects/{id}",
    method: "get",
    operationId: "getProject",
    summary: "Get a single project by ID",
    tags: ["Projects"],
    auth: "bearer",
    pathParams: [
      {
        name: "id",
        description: "Project identifier.",
        schema: z.string().min(1),
      },
    ],
    responses: {
      "200": {
        description: "Project record.",
        schemaName: "ProjectResponse",
      },
      "401": {
        description: "Missing or invalid bearer token.",
        schemaName: "ErrorResponse",
      },
      "403": {
        description: "Forbidden by tenant RBAC policy.",
        schemaName: "ErrorResponse",
      },
      "404": {
        description: "Project not found in the active tenant.",
        schemaName: "ErrorResponse",
      },
      "429": {
        description: "Free-tier rate limit exceeded.",
        schemaName: "ErrorResponse",
      },
    },
  },
  {
    path: "/api/projects/{id}",
    method: "delete",
    operationId: "deleteProject",
    summary: "Delete a project by ID",
    tags: ["Projects"],
    auth: "bearer",
    pathParams: [
      {
        name: "id",
        description: "Project identifier.",
        schema: z.string().min(1),
      },
    ],
    responses: {
      "200": {
        description: "Deletion confirmation.",
        schemaName: "DeleteProjectResponse",
      },
      "401": {
        description: "Missing or invalid bearer token.",
        schemaName: "ErrorResponse",
      },
      "403": {
        description: "Forbidden by tenant RBAC policy.",
        schemaName: "ErrorResponse",
      },
      "404": {
        description: "Project not found in the active tenant.",
        schemaName: "ErrorResponse",
      },
      "429": {
        description: "Free-tier rate limit exceeded.",
        schemaName: "ErrorResponse",
      },
    },
  },
  {
    path: "/api/projects/{id}/imports",
    method: "post",
    operationId: "importProjectCapture",
    summary: "Import and sanitize an extension DOM capture into a project",
    tags: ["Imports"],
    auth: "bearer",
    pathParams: [
      {
        name: "id",
        description: "Target project identifier.",
        schema: z.string().min(1),
      },
    ],
    requestBody: {
      description: "Chrome extension DOM capture payload.",
      required: true,
      schemaName: "ExtensionCapturePayload",
    },
    responses: {
      "201": {
        description: "Recorded import metadata and sanitized prototype document.",
        schemaName: "ProjectImportResponse",
      },
      "400": {
        description: "Invalid JSON or schema validation failure.",
        schemaName: "ValidationErrorResponse",
      },
      "401": {
        description: "Missing or invalid bearer token.",
        schemaName: "ErrorResponse",
      },
      "403": {
        description: "Forbidden by tenant RBAC policy.",
        schemaName: "ErrorResponse",
      },
      "404": {
        description: "Target project not found in the active tenant.",
        schemaName: "ErrorResponse",
      },
      "413": {
        description: "Import payload exceeds free-tier size limit.",
        schemaName: "ErrorResponse",
      },
      "429": {
        description: "Free-tier rate limit exceeded.",
        schemaName: "ErrorResponse",
      },
    },
  },
  {
    path: "/api/billing/{path}",
    method: "get",
    operationId: "getBillingDisabled",
    summary: "Billing skeleton endpoint (disabled in free tier)",
    description:
      "All /api/billing/* routes return 501 Not Implemented while billingEnabled is false.",
    tags: ["Billing"],
    auth: "none",
    pathParams: [
      {
        name: "path",
        description: "Billing sub-resource path.",
        schema: z.string().min(1),
      },
    ],
    responses: {
      "501": {
        description: "Billing routes are disabled during the free tier phase.",
        schemaName: "BillingDisabledResponse",
      },
    },
  },
  {
    path: "/api/billing/{path}",
    method: "post",
    operationId: "postBillingDisabled",
    summary: "Billing skeleton write endpoint (disabled in free tier)",
    description:
      "All /api/billing/* routes return 501 Not Implemented while billingEnabled is false.",
    tags: ["Billing"],
    auth: "none",
    pathParams: [
      {
        name: "path",
        description: "Billing sub-resource path.",
        schema: z.string().min(1),
      },
    ],
    responses: {
      "501": {
        description: "Billing routes are disabled during the free tier phase.",
        schemaName: "BillingDisabledResponse",
      },
    },
  },
] as const;
