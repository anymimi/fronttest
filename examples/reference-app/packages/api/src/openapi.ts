import {
  ZodArray,
  ZodBoolean,
  ZodDefault,
  ZodEffects,
  ZodEnum,
  ZodLiteral,
  ZodNullable,
  ZodNumber,
  ZodObject,
  ZodOptional,
  ZodRecord,
  ZodString,
  ZodUnion,
  type ZodTypeAny,
} from "zod";
import {
  API_CONTRACT_SCHEMAS,
  API_ROUTE_CONTRACTS,
  type ApiContractSchemaName,
  type HttpMethod,
} from "./contracts.js";

export const OPENAPI_VERSION = "3.1.0" as const;

export type JsonSchemaObject = Record<string, unknown>;

export interface OpenApiInfo {
  title: string;
  version: string;
  description: string;
}

export interface OpenApiDocument {
  openapi: typeof OPENAPI_VERSION;
  info: OpenApiInfo;
  tags: Array<{ name: string; description: string }>;
  paths: Record<string, Partial<Record<HttpMethod, Record<string, unknown>>>>;
  components: {
    securitySchemes: Record<string, Record<string, unknown>>;
    schemas: Record<string, JsonSchemaObject>;
  };
}

function unwrapOptionalAndDefault(schema: ZodTypeAny): {
  inner: ZodTypeAny;
  isOptional: boolean;
  hasDefault: boolean;
  defaultValue?: unknown;
} {
  let current: ZodTypeAny = schema;
  let isOptional = false;
  let hasDefault = false;
  let defaultValue: unknown;

  while (true) {
    if (current instanceof ZodOptional) {
      isOptional = true;
      current = current._def.innerType;
      continue;
    }
    if (current instanceof ZodDefault) {
      isOptional = true;
      hasDefault = true;
      defaultValue = current._def.defaultValue();
      current = current._def.innerType;
      continue;
    }
    break;
  }

  return { inner: current, isOptional, hasDefault, defaultValue };
}

function buildSchemaRefLookup(): Map<ZodTypeAny, ApiContractSchemaName> {
  const lookup = new Map<ZodTypeAny, ApiContractSchemaName>();
  for (const [name, schema] of Object.entries(API_CONTRACT_SCHEMAS)) {
    lookup.set(schema, name as ApiContractSchemaName);
  }
  return lookup;
}

export function zodToOpenApiSchema(
  schema: ZodTypeAny,
  refLookup: Map<ZodTypeAny, ApiContractSchemaName> = buildSchemaRefLookup(),
  skipSelfRef = false,
): JsonSchemaObject {
  if (!skipSelfRef) {
    const refName = refLookup.get(schema);
    if (refName) {
      return { $ref: `#/components/schemas/${refName}` };
    }
  }

  if (schema instanceof ZodOptional) {
    return zodToOpenApiSchema(schema._def.innerType, refLookup, false);
  }

  if (schema instanceof ZodDefault) {
    const inner = zodToOpenApiSchema(schema._def.innerType, refLookup, false);
    const defaultValue = schema._def.defaultValue();
    if ("$ref" in inner) {
      return {
        allOf: [inner],
        default: defaultValue,
      };
    }
    return {
      ...inner,
      default: defaultValue,
    };
  }

  if (schema instanceof ZodNullable) {
    const inner = zodToOpenApiSchema(schema._def.innerType, refLookup, false);
    if (typeof inner.type === "string") {
      return {
        ...inner,
        type: [inner.type, "null"],
      };
    }
    return {
      anyOf: [inner, { type: "null" }],
    };
  }

  if (schema instanceof ZodEffects) {
    return zodToOpenApiSchema(schema._def.schema, refLookup, false);
  }

  if (schema instanceof ZodLiteral) {
    const value = schema._def.value;
    const valueType =
      typeof value === "string"
        ? "string"
        : typeof value === "number"
          ? "number"
          : typeof value === "boolean"
            ? "boolean"
            : undefined;
    return valueType ? { type: valueType, const: value } : { const: value };
  }

  if (schema instanceof ZodEnum) {
    return {
      type: "string",
      enum: [...schema._def.values],
    };
  }

  if (schema instanceof ZodString) {
    const out: JsonSchemaObject = { type: "string" };
    for (const check of schema._def.checks) {
      if (check.kind === "min") {
        out.minLength = check.value;
      } else if (check.kind === "max") {
        out.maxLength = check.value;
      } else if (check.kind === "email") {
        out.format = "email";
      } else if (check.kind === "uuid") {
        out.format = "uuid";
      } else if (check.kind === "url") {
        out.format = "uri";
      }
    }
    return out;
  }

  if (schema instanceof ZodNumber) {
    let isInt = false;
    const out: JsonSchemaObject = { type: "number" };
    for (const check of schema._def.checks) {
      if (check.kind === "int") {
        isInt = true;
      } else if (check.kind === "min") {
        out.minimum = check.value;
      } else if (check.kind === "max") {
        out.maximum = check.value;
      }
    }
    if (isInt) {
      out.type = "integer";
    }
    return out;
  }

  if (schema instanceof ZodBoolean) {
    return { type: "boolean" };
  }

  if (schema instanceof ZodArray) {
    return {
      type: "array",
      items: zodToOpenApiSchema(schema._def.type, refLookup, false),
    };
  }

  if (schema instanceof ZodRecord) {
    return {
      type: "object",
      additionalProperties: zodToOpenApiSchema(
        schema._def.valueType,
        refLookup,
        false,
      ),
    };
  }

  if (schema instanceof ZodUnion) {
    const options = schema._def.options as ZodTypeAny[];
    return {
      anyOf: options.map((opt) => zodToOpenApiSchema(opt, refLookup, false)),
    };
  }

  if (schema instanceof ZodObject) {
    const shape = schema.shape as Record<string, ZodTypeAny>;
    const properties: Record<string, JsonSchemaObject> = {};
    const required: string[] = [];

    for (const key of Object.keys(shape).sort()) {
      const propSchema = shape[key];
      if (!propSchema) {
        continue;
      }
      const { isOptional } = unwrapOptionalAndDefault(propSchema);
      properties[key] = zodToOpenApiSchema(propSchema, refLookup, false);
      if (!isOptional) {
        required.push(key);
      }
    }

    const out: JsonSchemaObject = {
      type: "object",
      properties,
      additionalProperties: false,
    };
    if (required.length > 0) {
      out.required = required;
    }
    return out;
  }

  // ZodUnknown / ZodAny / fallback
  return {};
}

function sortDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortDeep);
  }
  if (value !== null && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const entry = (value as Record<string, unknown>)[key];
      if (entry !== undefined) {
        sorted[key] = sortDeep(entry);
      }
    }
    return sorted;
  }
  return value;
}

export function buildOpenApiDocument(): OpenApiDocument {
  const refLookup = buildSchemaRefLookup();

  const schemas: Record<string, JsonSchemaObject> = {};
  for (const name of Object.keys(API_CONTRACT_SCHEMAS).sort()) {
    const schemaName = name as ApiContractSchemaName;
    schemas[schemaName] = zodToOpenApiSchema(
      API_CONTRACT_SCHEMAS[schemaName],
      refLookup,
      true,
    );
  }

  const paths: Record<
    string,
    Partial<Record<HttpMethod, Record<string, unknown>>>
  > = {};

  const sortedRoutes = [...API_ROUTE_CONTRACTS].sort((a, b) => {
    const pathCmp = a.path.localeCompare(b.path);
    return pathCmp !== 0 ? pathCmp : a.method.localeCompare(b.method);
  });

  for (const route of sortedRoutes) {
    const pathItem = (paths[route.path] ??= {});
    const operation: Record<string, unknown> = {
      operationId: route.operationId,
      summary: route.summary,
      tags: [...route.tags],
    };

    if (route.description) {
      operation.description = route.description;
    }

    if (route.auth === "bearer") {
      operation.security = [{ bearerAuth: [] }];
    }

    if (route.pathParams && route.pathParams.length > 0) {
      operation.parameters = route.pathParams.map((param) => ({
        name: param.name,
        in: "path",
        required: true,
        description: param.description,
        schema: zodToOpenApiSchema(param.schema, refLookup, false),
      }));
    }

    if (route.requestBody) {
      operation.requestBody = {
        description: route.requestBody.description,
        required: route.requestBody.required,
        content: {
          "application/json": {
            schema: {
              $ref: `#/components/schemas/${route.requestBody.schemaName}`,
            },
          },
        },
      };
    }

    const responses: Record<string, Record<string, unknown>> = {};
    for (const statusCode of Object.keys(route.responses).sort()) {
      const response = route.responses[statusCode];
      if (!response) {
        continue;
      }
      responses[statusCode] = {
        description: response.description,
        content: {
          "application/json": {
            schema: {
              $ref: `#/components/schemas/${response.schemaName}`,
            },
          },
        },
      };
    }
    operation.responses = responses;
    pathItem[route.method] = operation;
  }

  const doc: OpenApiDocument = {
    openapi: OPENAPI_VERSION,
    info: {
      title: "Front-Test API",
      version: "0.1.0",
      description:
        "Tenant-isolated prototype project and sanitized extension capture API.",
    },
    tags: [
      { name: "Auth", description: "Authentication and tenant switching" },
      { name: "Billing", description: "Free-tier disabled billing skeleton" },
      { name: "Imports", description: "Sanitized Chrome extension capture imports" },
      { name: "Projects", description: "Tenant-scoped prototype project CRUD" },
      { name: "System", description: "Health and OpenAPI discovery" },
    ],
    paths,
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "HMAC-SHA256",
          description:
            "Signed tenant-scoped bearer token issued by POST /api/auth/login.",
        },
      },
      schemas,
    },
  };

  return sortDeep(doc) as OpenApiDocument;
}

export function serializeOpenApiDocument(
  doc: OpenApiDocument = buildOpenApiDocument(),
): string {
  return `${JSON.stringify(sortDeep(doc), null, 2)}\n`;
}
