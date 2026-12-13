import { z } from "zod";
import { zodToJsonSchema } from "zod-to-json-schema";

export const PROTOTYPE_SCHEMA_VERSION = "1.0.0" as const;
export const LEGACY_SCHEMA_VERSION = "0.9.0" as const;

export const NodeRectSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().finite().min(1),
  height: z.number().finite().min(1),
});

export type NodeRect = z.infer<typeof NodeRectSchema>;

export const NodeTypeSchema = z.enum(["text", "box", "captured-html"]);
export type NodeType = z.infer<typeof NodeTypeSchema>;

export const PrototypeNodeSchema = z.object({
  id: z.string().min(1),
  type: NodeTypeSchema,
  label: z.string().optional(),
  rect: NodeRectSchema,
  text: z.string().optional(),
  html: z.string().optional(),
  css: z.string().optional(),
  zIndex: z.number().int().default(0),
  locked: z.boolean().default(false),
});

export type PrototypeNode = z.infer<typeof PrototypeNodeSchema>;

const HttpUrlSchema = z
  .string()
  .url()
  .refine(
    (val) => {
      try {
        const parsed = new URL(val);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "URL must use http or https protocol" },
  );

export const ViewportSchema = z.object({
  width: z.number().int().min(100).max(10000).default(1280),
  height: z.number().int().min(100).max(10000).default(800),
});

export type Viewport = z.infer<typeof ViewportSchema>;

export const PrototypeDocumentSchema = z.object({
  schemaVersion: z.literal(PROTOTYPE_SCHEMA_VERSION),
  id: z.string().min(1),
  title: z.string().min(1),
  sourceUrl: HttpUrlSchema.optional(),
  viewport: ViewportSchema.default({ width: 1280, height: 800 }),
  nodes: z.array(PrototypeNodeSchema),
  updatedAt: z.string().min(1),
});

export type PrototypeDocument = z.infer<typeof PrototypeDocumentSchema>;

/**
 * Legacy v0.9.0 (or unversioned) Git project document schema for backward-compatible round-trip migration.
 */
export const LegacyPrototypeDocumentV0Schema = z.object({
  schemaVersion: z.literal(LEGACY_SCHEMA_VERSION).optional(),
  id: z.string().min(1),
  title: z.string().min(1),
  sourceUrl: HttpUrlSchema.optional(),
  viewport: ViewportSchema.optional(),
  nodes: z.array(
    z.object({
      id: z.string().min(1),
      type: NodeTypeSchema.default("box"),
      label: z.string().optional(),
      x: z.number().finite().optional(),
      y: z.number().finite().optional(),
      width: z.number().finite().min(1).optional(),
      height: z.number().finite().min(1).optional(),
      rect: NodeRectSchema.optional(),
      text: z.string().optional(),
      html: z.string().optional(),
      css: z.string().optional(),
      zIndex: z.number().int().optional(),
      locked: z.boolean().optional(),
    }),
  ),
  updatedAt: z.string().min(1).optional(),
});

export type LegacyPrototypeDocumentV0 = z.infer<
  typeof LegacyPrototypeDocumentV0Schema
>;

export const ExtensionCapturedElementSchema = z.object({
  id: z.string().min(1).optional(),
  tag: z.string().min(1),
  text: z.string().optional(),
  html: z.string().optional(),
  rect: NodeRectSchema,
});

export type ExtensionCapturedElement = z.infer<
  typeof ExtensionCapturedElementSchema
>;

export const ExtensionCapturePayloadSchema = z.object({
  schemaVersion: z
    .enum([PROTOTYPE_SCHEMA_VERSION, LEGACY_SCHEMA_VERSION])
    .default(PROTOTYPE_SCHEMA_VERSION),
  sourceUrl: HttpUrlSchema,
  title: z.string().min(1),
  capturedAt: z.string().min(1),
  viewport: ViewportSchema.default({ width: 1280, height: 800 }),
  html: z.string(),
  css: z.string().optional(),
  elements: z.array(ExtensionCapturedElementSchema).optional(),
});

export type ExtensionCapturePayload = z.infer<
  typeof ExtensionCapturePayloadSchema
>;

export const prototypeDocumentJsonSchema = zodToJsonSchema(
  PrototypeDocumentSchema,
  "PrototypeDocument",
);

export const extensionCaptureJsonSchema = zodToJsonSchema(
  ExtensionCapturePayloadSchema,
  "ExtensionCapturePayload",
);
