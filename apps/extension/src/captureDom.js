// @ts-check

/**
 * @typedef {Object} CaptureViewport
 * @property {number} width
 * @property {number} height
 */

/**
 * @typedef {Object} CaptureMeta
 * @property {string} sourceUrl
 * @property {string} [title]
 * @property {string} [capturedAt]
 * @property {CaptureViewport} [viewport]
 */

/**
 * @typedef {Object} CapturedRect
 * @property {number} x
 * @property {number} y
 * @property {number} width
 * @property {number} height
 */

/**
 * @typedef {Object} CapturedElement
 * @property {string} id
 * @property {string} tag
 * @property {string} [text]
 * @property {string} [html]
 * @property {CapturedRect} rect
 */

/**
 * @typedef {Object} ExtensionCapturePayload
 * @property {"1.0.0"} schemaVersion
 * @property {string} sourceUrl
 * @property {string} title
 * @property {string} capturedAt
 * @property {CaptureViewport} viewport
 * @property {string} html
 * @property {string} [css]
 * @property {CapturedElement[]} elements
 */

const SKIPPED_TAGS = new Set([
  "script",
  "style",
  "noscript",
  "meta",
  "link",
  "head",
  "title",
]);

const TEXT_ONLY_TAGS = new Set([
  "h1",
  "h2",
  "h3",
  "h4",
  "p",
  "span",
  "label",
  "a",
]);

/**
 * Checks whether an element carries any event-handler or non-http(s) URL attributes
 * so it is routed through the HTML sanitizer rather than treated as plain text.
 * @param {Element} el
 * @returns {boolean}
 */
function hasPotentiallyUnsafeAttributes(el) {
  const attrs = el.attributes;
  for (let i = 0; i < attrs.length; i += 1) {
    const attr = attrs[i];
    if (!attr) continue;
    const name = attr.name.toLowerCase();
    const val = attr.value.trim().toLowerCase();
    if (name.startsWith("on")) return true;
    if (
      (name === "href" || name === "src" || name === "xlink:href") &&
      (val.startsWith("javascript:") ||
        val.startsWith("vbscript:") ||
        val.startsWith("data:"))
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Reads an element's layout rect, falling back to deterministic non-zero bounds
 * when executed in headless/non-layout environments such as jsdom.
 * @param {Element} el
 * @param {number} index
 * @returns {CapturedRect}
 */
function readSafeRect(el, index) {
  if (typeof el.getBoundingClientRect === "function") {
    const r = el.getBoundingClientRect();
    if (
      Number.isFinite(r.width) &&
      Number.isFinite(r.height) &&
      r.width >= 1 &&
      r.height >= 1
    ) {
      return {
        x: Math.round(r.left * 100) / 100,
        y: Math.round(r.top * 100) / 100,
        width: Math.round(r.width * 100) / 100,
        height: Math.round(r.height * 100) / 100,
      };
    }
  }
  return {
    x: 24,
    y: 24 + index * 56,
    width: 320,
    height: 44,
  };
}

/**
 * Collects inline <style> declarations without executing any scripts.
 * @param {Document | Element} root
 * @returns {string}
 */
function collectInlineCss(root) {
  const styles = root.querySelectorAll("style");
  /** @type {string[]} */
  const chunks = [];
  for (let i = 0; i < styles.length; i += 1) {
    const styleEl = styles[i];
    const cssText = styleEl?.textContent?.trim();
    if (cssText) {
      chunks.push(cssText);
    }
  }
  return chunks.join("\n");
}

/**
 * Pure serializer: converts a static or live DOM tree into a JSON payload
 * compatible with `@front-test/core`'s `parseExtensionCapture`.
 * Never executes any embedded scripts.
 *
 * @param {Document | Element} root
 * @param {CaptureMeta} meta
 * @returns {ExtensionCapturePayload}
 */
export function captureElementTree(root, meta) {
  if (!root) {
    throw new Error("captureElementTree requires a Document or Element root.");
  }
  if (!meta || typeof meta.sourceUrl !== "string" || !meta.sourceUrl.trim()) {
    throw new Error("captureElementTree requires meta.sourceUrl.");
  }

  const isDocument = root.nodeType === 9;
  const doc = isDocument ? /** @type {Document} */ (root) : root.ownerDocument;
  const container = isDocument
    ? (/** @type {Document} */ (root).body ??
      /** @type {Document} */ (root).documentElement)
    : /** @type {Element} */ (root);

  const viewport = {
    width: Math.max(100, Math.min(10000, Math.round(meta.viewport?.width ?? 1280))),
    height: Math.max(100, Math.min(10000, Math.round(meta.viewport?.height ?? 800))),
  };

  const title =
    meta.title?.trim() || doc?.title?.trim() || "Captured Page Prototype";
  const capturedAt = meta.capturedAt?.trim() || new Date().toISOString();
  const css = collectInlineCss(root);

  /** @type {CapturedElement[]} */
  const elements = [];

  if (container) {
    const children = container.children;
    for (let i = 0; i < children.length; i += 1) {
      const el = children[i];
      if (!el) continue;
      const tag = el.tagName.toLowerCase();
      if (SKIPPED_TAGS.has(tag)) continue;

      const id =
        el.getAttribute("id")?.trim() || `captured-${tag}-${elements.length + 1}`;
      const textContent = el.textContent?.trim() ?? "";
      const hasChildElements = el.children.length > 0;
      const isPlainTextNode =
        TEXT_ONLY_TAGS.has(tag) &&
        !hasChildElements &&
        textContent.length > 0 &&
        !hasPotentiallyUnsafeAttributes(el);

      const rect = readSafeRect(el, elements.length);

      if (isPlainTextNode) {
        elements.push({
          id,
          tag,
          text: textContent,
          rect,
        });
      } else {
        elements.push({
          id,
          tag,
          text: textContent || undefined,
          html: el.outerHTML,
          rect,
        });
      }
    }
  }

  return {
    schemaVersion: "1.0.0",
    sourceUrl: meta.sourceUrl.trim(),
    title,
    capturedAt,
    viewport,
    html: container ? container.innerHTML : "",
    css: css || undefined,
    elements,
  };
}
