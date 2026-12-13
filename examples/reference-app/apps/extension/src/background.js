// @ts-check

/**
 * Minimal MV3 service worker: coordinates activeTab capture via scripting API.
 * Strictly avoids broad host permissions or background tab tracking.
 */

/**
 * @typedef {Object} ChromeScriptingApi
 * @property {(injection: { target: { tabId: number }, files: string[] }) => Promise<unknown>} executeScript
 */

/**
 * @typedef {Object} ChromeTabsApi
 * @property {(query: { active: boolean, currentWindow: boolean }) => Promise<Array<{ id?: number }>>} query
 * @property {(tabId: number, message: unknown) => Promise<unknown>} sendMessage
 */

/**
 * @typedef {Object} ChromeRuntimeApi
 * @property {{ addListener: (cb: (msg: { type?: string }, _sender: unknown, sendResponse: (res: unknown) => void) => boolean) => void }} onMessage
 */

/**
 * @typedef {Object} ChromeApi
 * @property {ChromeRuntimeApi} [runtime]
 * @property {ChromeTabsApi} [tabs]
 * @property {ChromeScriptingApi} [scripting]
 */

/** @type {ChromeApi | undefined} */
const chromeApi =
  /** @type {{ chrome?: ChromeApi }} */ (/** @type {unknown} */ (globalThis))
    .chrome;

/**
 * Injects content script into the current activeTab and requests a DOM capture payload.
 * @returns {Promise<{ ok: boolean, payload?: unknown, error?: string }>}
 */
export async function triggerActiveTabCapture() {
  if (!chromeApi?.tabs || !chromeApi?.scripting) {
    return { ok: false, error: "Chrome extension APIs are unavailable." };
  }

  const tabs = await chromeApi.tabs.query({
    active: true,
    currentWindow: true,
  });
  const activeTabId = tabs[0]?.id;
  if (typeof activeTabId !== "number") {
    return { ok: false, error: "No active tab available for capture." };
  }

  await chromeApi.scripting.executeScript({
    target: { tabId: activeTabId },
    files: ["src/content.js"],
  });

  const response = await chromeApi.tabs.sendMessage(activeTabId, {
    type: "FRONT_TEST_CAPTURE_PAGE",
  });

  return /** @type {{ ok: boolean, payload?: unknown, error?: string }} */ (
    response ?? { ok: false, error: "No response from capture script." }
  );
}

if (chromeApi?.runtime?.onMessage) {
  chromeApi.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== "FRONT_TEST_TRIGGER_CAPTURE") {
      return false;
    }
    triggerActiveTabCapture()
      .then((res) => sendResponse(res))
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : "Capture failed",
        }),
      );
    return true;
  });
}
