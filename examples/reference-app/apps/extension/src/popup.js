// @ts-check

/** @type {{ runtime?: { sendMessage?: (msg: unknown) => Promise<{ ok?: boolean, payload?: unknown, error?: string }> } } | undefined} */
const chromeApi =
  /** @type {{ chrome?: { runtime?: { sendMessage?: (msg: unknown) => Promise<{ ok?: boolean, payload?: unknown, error?: string }> } } }} */ (
    /** @type {unknown} */ (globalThis)
  ).chrome;

/**
 * Formats a captured payload into pretty-printed JSON.
 * @param {unknown} payload
 * @returns {string}
 */
export function formatCaptureJson(payload) {
  return JSON.stringify(payload, null, 2);
}

/**
 * Binds popup UI buttons to trigger capture and copy JSON output.
 */
export function initPopup() {
  const captureBtn = /** @type {HTMLButtonElement | null} */ (
    document.getElementById("capture-btn")
  );
  const copyBtn = /** @type {HTMLButtonElement | null} */ (
    document.getElementById("copy-btn")
  );
  const outputEl = /** @type {HTMLTextAreaElement | null} */ (
    document.getElementById("output")
  );
  const statusEl = document.getElementById("status");

  if (!captureBtn || !copyBtn || !outputEl || !statusEl) {
    return;
  }

  captureBtn.addEventListener("click", async () => {
    statusEl.textContent = "Capturing active tab...";
    captureBtn.disabled = true;
    try {
      const response = await chromeApi?.runtime?.sendMessage?.({
        type: "FRONT_TEST_TRIGGER_CAPTURE",
      });
      if (!response?.ok || !response.payload) {
        statusEl.textContent = response?.error || "Capture failed.";
        return;
      }
      outputEl.value = formatCaptureJson(response.payload);
      copyBtn.disabled = false;
      statusEl.textContent = "Capture ready. Copy JSON into Front Test Cloud.";
    } catch (err) {
      statusEl.textContent =
        err instanceof Error ? err.message : "Capture failed.";
    } finally {
      captureBtn.disabled = false;
    }
  });

  copyBtn.addEventListener("click", async () => {
    if (!outputEl.value) return;
    try {
      await navigator.clipboard.writeText(outputEl.value);
      statusEl.textContent = "Copied JSON to clipboard.";
    } catch {
      outputEl.select();
      statusEl.textContent = "Selected JSON. Press Ctrl+C / Cmd+C to copy.";
    }
  });
}

if (typeof document !== "undefined") {
  initPopup();
}
