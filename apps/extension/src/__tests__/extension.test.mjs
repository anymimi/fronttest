// @ts-check
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  PROTOTYPE_SCHEMA_VERSION,
  parseExtensionCapture,
  parsePrototypeDocument,
  serializePrototypeDocument,
} from "@front-test/core";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { captureElementTree } from "../captureDom.js";

const dirname = path.dirname(fileURLToPath(import.meta.url));
const extensionRoot = path.resolve(dirname, "../..");

const FORBIDDEN_PERMISSIONS = [
  "<all_urls>",
  "*://*/*",
  "http://*/*",
  "https://*/*",
  "cookies",
  "tabs",
  "webRequest",
  "webRequestBlocking",
  "debugger",
];

describe("Chrome Extension MV3 manifest security gate", () => {
  const manifestPath = path.join(extensionRoot, "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

  it("enforces Manifest V3 with minimal permissions and existing entrypoints", () => {
    expect(manifest.manifest_version).toBe(3);
    expect(Array.isArray(manifest.permissions)).toBe(true);
    expect(manifest.permissions).toEqual(["activeTab", "scripting"]);

    expect(manifest.action?.default_popup).toBe("src/popup.html");
    expect(manifest.background?.service_worker).toBe("src/background.js");

    expect(
      fs.existsSync(path.join(extensionRoot, manifest.action.default_popup)),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(extensionRoot, manifest.background.service_worker),
      ),
    ).toBe(true);
  });

  it("forbids high-risk permissions, broad host_permissions, and unsafe-eval CSP", () => {
    const allDeclared = [
      ...(manifest.permissions ?? []),
      ...(manifest.optional_permissions ?? []),
      ...(manifest.host_permissions ?? []),
    ];

    for (const forbidden of FORBIDDEN_PERMISSIONS) {
      expect(allDeclared).not.toContain(forbidden);
    }

    const csp = JSON.stringify(manifest.content_security_policy ?? "");
    expect(csp.toLowerCase()).not.toContain("unsafe-eval");
    expect(csp.toLowerCase()).not.toContain("unsafe-inline");
  });
});

describe("DOM capture pure serializer -> Core parseExtensionCapture round-trip & XSS sanitization", () => {
  const STATIC_HTML_FIXTURE = `<!doctype html>
<html lang="en">
  <head>
    <title>Pricing Demo</title>
    <style>
      .plan-card { padding: 16px; color: #0f172a; }
    </style>
  </head>
  <body>
    <h1 id="hero-title">Cloud Pricing</h1>
    <p id="hero-desc">Simple transparent plans for product teams.</p>
    <section id="plan-card" class="plan-card">
      <h2>Starter Plan</h2>
      <button type="button">Get Started</button>
    </section>
    <script>window.__xssExecuted = true; alert("xss");</script>
    <img id="bad-img" src="https://example.com/pixel.png" onerror="alert(1)" alt="banner" />
    <a id="bad-link" href="javascript:alert(2)">Malicious Link</a>
    <iframe id="nested-frame" src="https://evil.example/embed"></iframe>
    <div id="bad-click" onclick="alert(3)">Interactive Div</div>
  </body>
</html>`;

  it("preserves legitimate structure and strips all XSS vectors through @front-test/core", () => {
    const dom = new JSDOM(STATIC_HTML_FIXTURE, {
      url: "https://example.com/pricing",
    });

    const payload = captureElementTree(dom.window.document, {
      sourceUrl: "https://example.com/pricing",
      capturedAt: "2026-12-09T09:00:00.000Z",
      viewport: { width: 1280, height: 800 },
    });

    // Inline script must never execute during capture
    expect(
      /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (dom.window))
        .__xssExecuted,
    ).toBeUndefined();

    expect(payload.schemaVersion).toBe(PROTOTYPE_SCHEMA_VERSION);
    expect(payload.sourceUrl).toBe("https://example.com/pricing");
    expect(payload.title).toBe("Pricing Demo");
    expect(payload.elements.length).toBeGreaterThanOrEqual(3);

    // Pass captured payload through @front-test/core Zod + DOMPurify parser
    const doc = parseExtensionCapture(payload);
    expect(doc.schemaVersion).toBe(PROTOTYPE_SCHEMA_VERSION);
    expect(doc.title).toBe("Pricing Demo");
    expect(doc.sourceUrl).toBe("https://example.com/pricing");

    // Legitimate text nodes preserved
    const heroTitle = doc.nodes.find((n) => n.id === "hero-title");
    expect(heroTitle?.type).toBe("text");
    expect(heroTitle?.text).toBe("Cloud Pricing");

    const heroDesc = doc.nodes.find((n) => n.id === "hero-desc");
    expect(heroDesc?.type).toBe("text");
    expect(heroDesc?.text).toBe("Simple transparent plans for product teams.");

    // Legitimate structural section preserved
    const planCard = doc.nodes.find((n) => n.id === "plan-card");
    expect(planCard?.type).toBe("captured-html");
    expect(planCard?.html).toContain("Starter Plan");
    expect(planCard?.html).toContain("Get Started");

    // Round-trip serialize -> parse must succeed
    const serialized = serializePrototypeDocument(doc);
    const reparsed = parsePrototypeDocument(JSON.parse(serialized));
    expect(reparsed.id).toBe(doc.id);
    expect(reparsed.nodes.length).toBe(doc.nodes.length);

    // Every sanitized HTML payload must have 0 XSS vectors
    const allHtml = reparsed.nodes
      .map((n) => n.html ?? "")
      .join("\n")
      .toLowerCase();
    expect(allHtml).not.toContain("<script");
    expect(allHtml).not.toContain("onerror=");
    expect(allHtml).not.toContain("onclick=");
    expect(allHtml).not.toContain("javascript:");
    expect(allHtml).not.toContain("<iframe");
  });

  it("rejects capture when meta.sourceUrl is missing", () => {
    const dom = new JSDOM("<body><p>Hello</p></body>");
    expect(() =>
      captureElementTree(dom.window.document, { sourceUrl: "" }),
    ).toThrow(/sourceUrl/i);
  });
});
