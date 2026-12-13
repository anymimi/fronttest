import { z } from "zod";
import { PrototypeDocumentSchema } from "@front-test/core";

export const ACP_JSONRPC_VERSION = "2.0" as const;

export const ACP_ERROR_CODES = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
  INVALID_BRANCH_NAME: -32001,
  PATH_TRAVERSAL_BLOCKED: -32002,
  GIT_COMMAND_FAILED: -32003,
} as const;

export type AcpErrorCode =
  (typeof ACP_ERROR_CODES)[keyof typeof ACP_ERROR_CODES];

export const AcpRequestIdSchema = z.union([
  z.string().min(1),
  z.number().int(),
]);
export type AcpRequestId = z.infer<typeof AcpRequestIdSchema>;

export const StatusPingParamsSchema = z
  .object({
    clientVersion: z.string().min(1).optional(),
  })
  .default({});

export const ProjectSyncParamsSchema = z.object({
  projectId: z.string().min(1),
  baseBranch: z.string().min(1).default("main"),
  document: PrototypeDocumentSchema,
});

export const CandidateFileChangeSchema = z.object({
  path: z.string().min(1),
  content: z.string(),
});

export const CandidateApplyParamsSchema = z.object({
  projectId: z.string().min(1),
  baseBranch: z.string().min(1).default("main"),
  candidateBranch: z.string().min(1),
  commitMessage: z.string().min(1).max(200),
  files: z.array(CandidateFileChangeSchema).min(1),
});

export const AcpStatusPingRequestSchema = z.object({
  jsonrpc: z.literal(ACP_JSONRPC_VERSION),
  id: AcpRequestIdSchema,
  method: z.literal("status.ping"),
  params: StatusPingParamsSchema.optional(),
});

export const AcpProjectSyncRequestSchema = z.object({
  jsonrpc: z.literal(ACP_JSONRPC_VERSION),
  id: AcpRequestIdSchema,
  method: z.literal("project.sync"),
  params: ProjectSyncParamsSchema,
});

export const AcpCandidateApplyRequestSchema = z.object({
  jsonrpc: z.literal(ACP_JSONRPC_VERSION),
  id: AcpRequestIdSchema,
  method: z.literal("candidate.apply"),
  params: CandidateApplyParamsSchema,
});

export const AcpRequestSchema = z.discriminatedUnion("method", [
  AcpStatusPingRequestSchema,
  AcpProjectSyncRequestSchema,
  AcpCandidateApplyRequestSchema,
]);

export type AcpRequest = z.infer<typeof AcpRequestSchema>;
export type AcpStatusPingRequest = z.infer<typeof AcpStatusPingRequestSchema>;
export type AcpProjectSyncRequest = z.infer<typeof AcpProjectSyncRequestSchema>;
export type AcpCandidateApplyRequest = z.infer<
  typeof AcpCandidateApplyRequestSchema
>;

export const AcpErrorObjectSchema = z.object({
  code: z.number().int(),
  message: z.string().min(1),
  data: z.unknown().optional(),
});

export type AcpErrorObject = z.infer<typeof AcpErrorObjectSchema>;

export const AcpSuccessResponseSchema = z
  .object({
    jsonrpc: z.literal(ACP_JSONRPC_VERSION),
    id: AcpRequestIdSchema,
    result: z.unknown(),
  })
  .strict()
  .refine((val) => Object.prototype.hasOwnProperty.call(val, "result"), {
    message: "Success response must include result property",
  });

export const AcpErrorResponseSchema = z
  .object({
    jsonrpc: z.literal(ACP_JSONRPC_VERSION),
    id: AcpRequestIdSchema.nullable(),
    error: AcpErrorObjectSchema,
  })
  .strict();

export const AcpResponseSchema = z.union([
  AcpErrorResponseSchema,
  AcpSuccessResponseSchema,
]);

export type AcpSuccessResponse<T = unknown> = {
  jsonrpc: typeof ACP_JSONRPC_VERSION;
  id: AcpRequestId;
  result: T;
};

export type AcpErrorResponse = z.infer<typeof AcpErrorResponseSchema>;
export type AcpResponse = z.infer<typeof AcpResponseSchema>;

export function parseAcpRequest(raw: unknown): AcpRequest {
  return AcpRequestSchema.parse(raw);
}

export function parseAcpResponse(raw: unknown): AcpResponse {
  return AcpResponseSchema.parse(raw);
}

export function createAcpSuccessResponse<T>(
  id: AcpRequestId,
  result: T,
): AcpSuccessResponse<T> {
  return {
    jsonrpc: ACP_JSONRPC_VERSION,
    id,
    result,
  };
}

export function createAcpErrorResponse(
  id: AcpRequestId | null,
  code: AcpErrorCode,
  message: string,
  data?: unknown,
): AcpErrorResponse {
  return AcpErrorResponseSchema.parse({
    jsonrpc: ACP_JSONRPC_VERSION,
    id,
    error: {
      code,
      message,
      ...(data !== undefined ? { data } : {}),
    },
  });
}
