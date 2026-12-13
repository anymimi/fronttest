// @ts-check

/**
 * Self-contained MV3 classic content script (injected via chrome.scripting.executeScript).
 * Must contain zero top-level import/export syntax and remain idempotent across repeated injections.
 */
(() => {
  const rootGlobal = /** @type {Record<string, unknown>} */ (
    /** @type {unknown} */ (globalThis)
  );

  if (rootGlobal.__FRONT_TEST_CONTENT_LOADED__) {
    return;
  }
  rootGlobal.__FRONT_TEST_CONTENT_LOADED__ = true;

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

  const CAPTURE_MESSAGE_TYPES = new Set([
    "FRONT_TEST_CAPTURE_PAGE",
    "FRONT_TEST_CAPTURE_DOM",
  ]);

  /**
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
   * @param {Element} el
   * @param {number} index
   * @returns {{ x: number, y: number, width: number, height: number }}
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
   * Captures the active document in a classic content-script context without executing page scripts.
   */
  function captureCurrentDocument() {
    const sourceUrl = window.location.href.trim();
    if (!sourceUrl) {
      throw new Error("captureCurrentDocument requires window.location.href.");
    }

    const container = document.body ?? document.documentElement;
    const viewport = {
      width: Math.max(
        100,
        Math.min(10000, Math.round(window.innerWidth || 1280)),
      ),
      height: Math.max(
        100,
        Math.min(10000, Math.round(window.innerHeight || 800)),
      ),
    };

    const title = document.title?.trim() || "Captured Page";
    const capturedAt = new Date().toISOString();
    const css = collectInlineCss(document);

    /** @type {Array<{ id: string, tag: string, text?: string, html?: string, rect: { x: number, y: number, width: number, height: number } }>} */
    const elements = [];

    if (container) {
      const children = container.children;
      for (let i = 0; i < children.length; i += 1) {
        const el = children[i];
        if (!el) continue;
        const tag = el.tagName.toLowerCase();
        if (SKIPPED_TAGS.has(tag)) continue;

        const id =
          el.getAttribute("id")?.trim() ||
          `captured-${tag}-${elements.length + 1}`;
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
      sourceUrl,
      title,
      capturedAt,
      viewport,
      html: container ? container.innerHTML : "",
      css: css || undefined,
      elements,
    };
  }

  /** @type {{ runtime?: { onMessage?: { addListener: (cb: (msg: { type?: string }, _sender: unknown, sendResponse: (res: unknown) => void) => boolean) => void } } } | undefined} */
  const chromeApi =
    /** @type {{ chrome?: { runtime?: { onMessage?: { addListener: (cb: (msg: { type?: string }, _sender: unknown, sendResponse: (res: unknown) => void) => boolean) => void } } } }} */ (
      /** @type {unknown} */ (rootGlobal)
    ).chrome;

  if (chromeApi?.runtime?.onMessage?.addListener) {
    chromeApi.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message?.type || !CAPTURE_MESSAGE_TYPES.has(message.type)) {
        return false;
      }
      try {
        const payload = captureCurrentDocument();
        sendResponse({ ok: true, payload });
      } catch (err) {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : "Capture failed",
        });
      }
      return true;
    });
  }
})();
