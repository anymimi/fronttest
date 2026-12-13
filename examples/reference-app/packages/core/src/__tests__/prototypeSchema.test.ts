import { describe, expect, it } from "vitest";
import {
  PROTOTYPE_SCHEMA_VERSION,
  PrototypeDocumentSchema,
  extensionCaptureJsonSchema,
  parseExtensionCapture,
  parsePrototypeDocument,
  prototypeDocumentJsonSchema,
  serializePrototypeDocument,
} from "../index.js";

describe("Prototype Zod & JSON Schema + round-trip fixtures", () => {
  it("exports valid JSON Schemas for PrototypeDocument and ExtensionCapturePayload", () => {
    expect(prototypeDocumentJsonSchema).toBeDefined();
    expect(JSON.stringify(prototypeDocumentJsonSchema)).toContain(
      "schemaVersion",
    );
    expect(extensionCaptureJsonSchema).toBeDefined();
    expect(JSON.stringify(extensionCaptureJsonSchema)).toContain("sourceUrl");
  });

  it("migrates legacy v0.9.0 Git project fixture and round-trips losslessly", () => {
    const legacyFixture = {
      schemaVersion: "0.9.0",
      id: "legacy-proj-1",
      title: "Legacy Marketing Page",
      sourceUrl: "https://example.com/landing",
      nodes: [
        {
          id: "hero-title",
          type: "text",
          x: 40,
          y: 24,
          width: 320,
          height: 48,
          text: "Welcome to Front Test",
        },
        {
          id: "legacy-html",
          type: "captured-html",
          rect: { x: 40, y: 96, width: 600, height: 300 },
          html: '<section><h2>Section</h2><script>alert("xss")</script></section>',
        },
      ],
    };

    const migrated = parsePrototypeDocument(legacyFixture);
    expect(migrated.schemaVersion).toBe(PROTOTYPE_SCHEMA_VERSION);
    expect(migrated.nodes).toHaveLength(2);
    expect(migrated.nodes[0]?.rect).toEqual({
      x: 40,
      y: 24,
      width: 320,
      height: 48,
    });
    expect(migrated.nodes[1]?.html).not.toContain("<script");
    expect(migrated.nodes[1]?.html).toContain("<h2>Section</h2>");

    const serialized = serializePrototypeDocument(migrated);
    const roundTripped = parsePrototypeDocument(JSON.parse(serialized));
    expect(roundTripped).toEqual(migrated);
  });

  it("converts Chrome Extension capture JSON into validated, sanitized PrototypeDocument", () => {
    const extensionFixture = {
      schemaVersion: "1.0.0",
      sourceUrl: "https://docs.example.org/pricing",
      title: "Captured Pricing Page",
      capturedAt: "2026-12-08T09:00:00.000Z",
      viewport: { width: 1280, height: 800 },
      html: '<main><h1>Pricing</h1><img src="x" onerror="alert(1)" /></main>',
      css: ".card { padding: 12px; } @import url('https://evil.test/a.css');",
      elements: [
        {
          id: "el-heading",
          tag: "h1",
          text: "Pricing",
          rect: { x: 32, y: 20, width: 240, height: 40 },
        },
        {
          id: "el-card",
          tag: "div",
          html: '<div class="card"><a href="javascript:alert(1)">Buy</a><p>Free tier</p></div>',
          rect: { x: 32, y: 80, width: 320, height: 180 },
        },
      ],
    };

    const doc = parseExtensionCapture(extensionFixture);
    expect(PrototypeDocumentSchema.safeParse(doc).success).toBe(true);
    expect(doc.nodes).toHaveLength(2);
    expect(doc.nodes[0]?.type).toBe("text");
    expect(doc.nodes[0]?.text).toBe("Pricing");

    const cardNode = doc.nodes[1];
    expect(cardNode?.type).toBe("captured-html");
    expect(cardNode?.html).toContain("Free tier");
    expect(cardNode?.html).not.toContain("javascript:");
    expect(cardNode?.css).not.toContain("@import");
    expect(cardNode?.css).toContain("padding: 12px");
  });

  it("falls back to single root captured-html node when elements array is omitted", () => {
    const doc = parseExtensionCapture({
      sourceUrl: "https://example.com/",
      title: "Simple Page",
      capturedAt: "2026-12-08T09:05:00.000Z",
      html: "<article><p>Hello world</p></article>",
    });

    expect(doc.nodes).toHaveLength(1);
    expect(doc.nodes[0]?.id).toBe("captured-root");
    expect(doc.nodes[0]?.html).toContain("<p>Hello world</p>");
  });

  it("rejects invalid Extension payloads and non-http(s) URLs", () => {
    expect(() =>
      parseExtensionCapture({
        sourceUrl: "javascript:alert(1)",
        title: "Evil",
        capturedAt: "2026-12-08T09:05:00.000Z",
        html: "<p>bad</p>",
      }),
    ).toThrow();

    expect(() =>
      PrototypeDocumentSchema.parse({
        schemaVersion: "1.0.0",
        id: "bad-rect",
        title: "Bad Rect",
        nodes: [
          {
            id: "n1",
            type: "box",
            rect: { x: 0, y: 0, width: 0, height: 10 },
          },
        ],
        updatedAt: "2026-12-08T09:05:00.000Z",
      }),
    ).toThrow();
  });
});
