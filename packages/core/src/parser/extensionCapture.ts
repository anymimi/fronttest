import {
  ExtensionCapturePayloadSchema,
  LegacyPrototypeDocumentV0Schema,
  PROTOTYPE_SCHEMA_VERSION,
  PrototypeDocumentSchema,
  type PrototypeDocument,
  type PrototypeNode,
} from "../schema/prototype.js";
import { sanitizeCss, sanitizeHtml } from "../sanitizer/htmlSanitizer.js";

function stableIdFromUrl(sourceUrl: string, capturedAt: string): string {
  const slug = sourceUrl
    .replace(/^https?:\/\//i, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32)
    .toLowerCase();
  const ts = capturedAt.replace(/[^0-9]/g, "").slice(0, 14) || "0";
  return `capture-${slug || "page"}-${ts}`;
}

function sanitizeNode(node: PrototypeNode): PrototypeNode {
  return {
    ...node,
    html: node.html !== undefined ? sanitizeHtml(node.html) : undefined,
    css: node.css !== undefined ? sanitizeCss(node.css) : undefined,
  };
}

/**
 * Pure converter: Chrome Extension DOM capture payload -> validated, sanitized PrototypeDocument.
 * Always enforces Zod schema validation and strict HTML/CSS sanitization on output.
 */
export function parseExtensionCapture(rawInput: unknown): PrototypeDocument {
  const payload = ExtensionCapturePayloadSchema.parse(rawInput);
  const safeCss = payload.css ? sanitizeCss(payload.css) : undefined;
  const safeRootHtml = sanitizeHtml(payload.html);

  const nodes: PrototypeNode[] = [];

  if (payload.elements && payload.elements.length > 0) {
    payload.elements.forEach((el, index) => {
      const nodeId = el.id ?? `captured-el-${index + 1}`;
      const isTextOnly =
        !el.html &&
        typeof el.text === "string" &&
        ["p", "h1", "h2", "h3", "h4", "span", "label", "a"].includes(
          el.tag.toLowerCase(),
        );

      if (isTextOnly) {
        nodes.push({
          id: nodeId,
          type: "text",
          label: el.tag.toLowerCase(),
          rect: el.rect,
          text: el.text,
          zIndex: index,
          locked: false,
        });
      } else {
        nodes.push({
          id: nodeId,
          type: "captured-html",
          label: el.tag.toLowerCase(),
          rect: el.rect,
          text: el.text,
          html: sanitizeHtml(el.html ?? el.text ?? ""),
          css: safeCss,
          zIndex: index,
          locked: false,
        });
      }
    });
  } else {
    nodes.push({
      id: "captured-root",
      type: "captured-html",
      label: "page",
      rect: {
        x: 0,
        y: 0,
        width: payload.viewport.width,
        height: payload.viewport.height,
      },
      html: safeRootHtml,
      css: safeCss,
      zIndex: 0,
      locked: false,
    });
  }

  return PrototypeDocumentSchema.parse({
    schemaVersion: PROTOTYPE_SCHEMA_VERSION,
    id: stableIdFromUrl(payload.sourceUrl, payload.capturedAt),
    title: payload.title,
    sourceUrl: payload.sourceUrl,
    viewport: payload.viewport,
    nodes: nodes.map(sanitizeNode),
    updatedAt: payload.capturedAt,
  });
}

/**
 * Parses a v1.0.0 or legacy v0.9.0/unversioned PrototypeDocument,
 * migrating legacy formats to v1.0.0 and sanitizing all HTML/CSS payloads.
 */
export function parsePrototypeDocument(rawInput: unknown): PrototypeDocument {
  const v1 = PrototypeDocumentSchema.safeParse(rawInput);
  if (v1.success) {
    return PrototypeDocumentSchema.parse({
      ...v1.data,
      nodes: v1.data.nodes.map(sanitizeNode),
    });
  }

  const v0 = LegacyPrototypeDocumentV0Schema.parse(rawInput);
  const migratedNodes: PrototypeNode[] = v0.nodes.map((node, index) => ({
    id: node.id,
    type: node.type,
    label: node.label,
    rect: node.rect ?? {
      x: node.x ?? 0,
      y: node.y ?? 0,
      width: node.width ?? 200,
      height: node.height ?? 100,
    },
    text: node.text,
    html: node.html !== undefined ? sanitizeHtml(node.html) : undefined,
    css: node.css !== undefined ? sanitizeCss(node.css) : undefined,
    zIndex: node.zIndex ?? index,
    locked: node.locked ?? false,
  }));

  return PrototypeDocumentSchema.parse({
    schemaVersion: PROTOTYPE_SCHEMA_VERSION,
    id: v0.id,
    title: v0.title,
    sourceUrl: v0.sourceUrl,
    viewport: v0.viewport ?? { width: 1280, height: 800 },
    nodes: migratedNodes,
    updatedAt: v0.updatedAt ?? "1970-01-01T00:00:00.000Z",
  });
}

export function serializePrototypeDocument(doc: PrototypeDocument): string {
  const validated = PrototypeDocumentSchema.parse({
    ...doc,
    nodes: doc.nodes.map(sanitizeNode),
  });
  return JSON.stringify(validated, null, 2);
}
