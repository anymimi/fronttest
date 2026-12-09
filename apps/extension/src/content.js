// @ts-check
import { captureElementTree } from "./captureDom.js";

/**
 * Captures the active document in a content-script context without executing page scripts.
 * @returns {import("./captureDom.js").ExtensionCapturePayload}
 */
export function captureCurrentDocument() {
  return captureElementTree(document, {
    sourceUrl: window.location.href,
    title: document.title || "Captured Page",
    capturedAt: new Date().toISOString(),
    viewport: {
      width: window.innerWidth || 1280,
      height: window.innerHeight || 800,
    },
  });
}

/** @type {{ runtime?: { onMessage?: { addListener: (cb: (msg: { type?: string }, _sender: unknown, sendResponse: (res: unknown) => void) => boolean) => void } } } | undefined} */
const chromeApi =
  /** @type {{ chrome?: { runtime?: { onMessage?: { addListener: (cb: (msg: { type?: string }, _sender: unknown, sendResponse: (res: unknown) => void) => boolean) => void } } } }} */ (
    /** @type {unknown} */ (globalThis)
  ).chrome;

if (chromeApi?.runtime?.onMessage) {
  chromeApi.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== "FRONT_TEST_CAPTURE_PAGE") {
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
