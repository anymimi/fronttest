// @ts-check
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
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

    const popupHtml = fs.readFileSync(
      path.join(extensionRoot, manifest.action.default_popup),
      "utf8",
    );
    expect(popupHtml).toContain('<script type="module" src="./popup.js"></script>');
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

describe("MV3 classic content script (node:vm) execution & idempotency", () => {
  const contentScriptPath = path.join(extensionRoot, "src/content.js");
  const contentSource = fs.readFileSync(contentScriptPath, "utf8");

  const CLASSIC_FIXTURE_HTML = `<!doctype html>
<html lang="en">
  <head>
    <title>Classic Script Demo</title>
    <style>.cta { background: #1d4ed8; color: #ffffff; }</style>
  </head>
  <body>
    <h1 id="headline">MV3 Capture</h1>
    <p id="subhead">Classic script injection test.</p>
    <section id="cta-box" class="cta">
      <button type="button">Launch</button>
    </section>
    <script>window.__xssExecuted = true;</script>
    <img id="xss-img" src="https://example.com/a.png" onerror="alert(1)" alt="x" />
    <a id="xss-link" href="javascript:alert(2)">Bad Link</a>
    <iframe id="xss-frame" src="https://evil.example"></iframe>
    <div id="xss-div" onclick="alert(3)">Click</div>
  </body>
</html>`;

  it("compiles as a classic script without ESM syntax, stays idempotent on repeated injection, and matches captureDom output", () => {
    // Must not contain top-level ES module syntax
    expect(contentSource).not.toMatch(/^\s*(import|export)\b/m);

    // Must compile cleanly as a classic script in V8 (throws SyntaxError on import/export)
    const script = new vm.Script(contentSource, {
      filename: "src/content.js",
    });

    const dom = new JSDOM(CLASSIC_FIXTURE_HTML, {
      url: "https://example.com/mv3-demo",
    });

    /** @type {Array<(msg: { type?: string }, sender: unknown, sendResponse: (res: unknown) => void) => boolean>} */
    const listeners = [];

    /** @type {Record<string, unknown>} */
    const sandbox = {
      window: dom.window,
      document: dom.window.document,
      chrome: {
        runtime: {
          onMessage: {
            /**
             * @param {(msg: { type?: string }, sender: unknown, sendResponse: (res: unknown) => void) => boolean} cb
             */
            addListener(cb) {
              listeners.push(cb);
            },
          },
        },
      },
    };
    sandbox.globalThis = sandbox;
    const context = vm.createContext(sandbox);

    // Simulate repeated clicks / repeated chrome.scripting.executeScript injections
    expect(() => script.runInContext(context)).not.toThrow();
    expect(() => script.runInContext(context)).not.toThrow();

    expect(sandbox.__FRONT_TEST_CONTENT_LOADED__).toBe(true);
    expect(listeners).toHaveLength(1);

    const listener = listeners[0];
    expect(listener).toBeTypeOf("function");
    if (!listener) {
      throw new Error("Expected content script to register an onMessage listener");
    }

    // Unrelated messages must be ignored
    let ignoredCalled = false;
    const ignoredHandled = listener(
      { type: "UNRELATED_EVENT" },
      {},
      () => {
        ignoredCalled = true;
      },
    );
    expect(ignoredHandled).toBe(false);
    expect(ignoredCalled).toBe(false);

    // Trigger FRONT_TEST_CAPTURE_DOM and validate payload via @front-test/core
    /** @type {{ ok?: boolean, payload?: unknown, error?: string } | undefined} */
    let captureResponse;
    const handledDom = listener(
      { type: "FRONT_TEST_CAPTURE_DOM" },
      {},
      (res) => {
        captureResponse =
          /** @type {{ ok?: boolean, payload?: unknown, error?: string }} */ (
            res
          );
      },
    );
    expect(handledDom).toBe(true);
    expect(captureResponse?.ok).toBe(true);
    expect(captureResponse?.payload).toBeDefined();

    // Also verify FRONT_TEST_CAPTURE_PAGE (sent by background.js)
    /** @type {{ ok?: boolean, payload?: unknown, error?: string } | undefined} */
    let pageResponse;
    const handledPage = listener(
      { type: "FRONT_TEST_CAPTURE_PAGE" },
      {},
      (res) => {
        pageResponse =
          /** @type {{ ok?: boolean, payload?: unknown, error?: string }} */ (
            res
          );
      },
    );
    expect(handledPage).toBe(true);
    expect(pageResponse?.ok).toBe(true);

    // Compare structural parity against shared captureElementTree()
    const referencePayload = captureElementTree(dom.window.document, {
      sourceUrl: "https://example.com/mv3-demo",
      title: dom.window.document.title,
      capturedAt: "2026-12-10T00:00:00.000Z",
      viewport: {
        width: dom.window.innerWidth || 1280,
        height: dom.window.innerHeight || 800,
      },
    });
    const contentPayload = /** @type {typeof referencePayload} */ (
      captureResponse?.payload
    );

    expect(contentPayload.schemaVersion).toBe(referencePayload.schemaVersion);
    expect(contentPayload.sourceUrl).toBe(referencePayload.sourceUrl);
    expect(contentPayload.title).toBe(referencePayload.title);
    expect(contentPayload.viewport).toEqual(referencePayload.viewport);
    expect(contentPayload.html).toBe(referencePayload.html);
    expect(contentPayload.css).toBe(referencePayload.css);
    expect(contentPayload.elements).toEqual(referencePayload.elements);

    // Validate through @front-test/core parseExtensionCapture & XSS sanitization
    const doc = parseExtensionCapture(contentPayload);
    expect(doc.schemaVersion).toBe(PROTOTYPE_SCHEMA_VERSION);
    expect(doc.title).toBe("Classic Script Demo");
    expect(doc.sourceUrl).toBe("https://example.com/mv3-demo");

    const allHtml = doc.nodes
      .map((n) => n.html ?? "")
      .join("\n")
      .toLowerCase();
    expect(allHtml).not.toContain("<script");
    expect(allHtml).not.toContain("onerror=");
    expect(allHtml).not.toContain("onclick=");
    expect(allHtml).not.toContain("javascript:");
    expect(allHtml).not.toContain("<iframe");
  });
});
