/**
 * Front Test — AI assistant: thin, strictly read-only adapter over the workspace.
 *
 * The assistant never touches the user's project and never starts runs.
 * Everything it reads comes from the Front Test workspace (FRONT_TEST_HOME,
 * default ~/.front-test). The only write it can perform is saving non-secret
 * assistant settings (provider/model/baseUrl) into the workspace config.json.
 *
 * `src/workspace.mjs` is loaded lazily so this module (and its tests) also
 * work with an injected workspace implementation.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const RUN_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/** @param {unknown} runId */
export function isValidRunId(runId) {
  // Mirrors workspace.isValidRunId conservatively; the workspace re-validates too.
  return typeof runId === 'string' && RUN_ID_RE.test(runId) && !runId.includes('..');
}

export function defaultHome() {
  const fromEnv = process.env.FRONT_TEST_HOME;
  return fromEnv && fromEnv.trim() ? path.resolve(fromEnv) : path.join(os.homedir(), '.front-test');
}

async function tryImport(specifier) {
  try {
    return await import(specifier);
  } catch (err) {
    if (err && (err.code === 'ERR_MODULE_NOT_FOUND' || err.code === 'MODULE_NOT_FOUND')) return null;
    throw err;
  }
}

function readJsonFile(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Create the workspace adapter.
 * @param {{ workspace?: object }} [deps] injected workspace module (tests / embedding)
 */
export function createWorkspaceAdapter(deps = {}) {
  let wsPromise = null;
  const loadWs = () => {
    if (deps.workspace) return Promise.resolve(deps.workspace);
    wsPromise ??= tryImport('../workspace.mjs').then((m) => m || {});
    return wsPromise;
  };

  async function home() {
    const ws = await loadWs();
    if (typeof ws.getHome === 'function') return ws.getHome();
    return defaultHome();
  }

  async function readConfig() {
    const ws = await loadWs();
    if (typeof ws.readConfig === 'function') return (await ws.readConfig()) || {};
    return readJsonFile(path.join(await home(), 'config.json')) || {};
  }

  /** Replace one top-level key of the workspace config.json (mode 0600). */
  async function replaceConfigKey(key, value) {
    const ws = await loadWs();
    if (typeof ws.writeConfig === 'function') {
      // workspace.writeConfig merges one level deep; drop the key first so removed fields disappear.
      await ws.writeConfig({ [key]: undefined });
      return ws.writeConfig({ [key]: value });
    }
    const dir = await home();
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'config.json');
    const next = { ...(readJsonFile(file) || {}), [key]: value };
    fs.writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
    fs.chmodSync(file, 0o600);
    return next;
  }

  async function listRuns(opts = {}) {
    const ws = await loadWs();
    if (typeof ws.listRuns !== 'function') return [];
    const runs = await ws.listRuns(opts);
    return Array.isArray(runs) ? runs : runs?.runs || [];
  }

  async function getRun(runId) {
    if (!isValidRunId(runId)) throw new Error(`Invalid run id: ${String(runId).slice(0, 64)}`);
    const ws = await loadWs();
    if (typeof ws.getRun !== 'function') return null;
    return (await ws.getRun(runId)) || null;
  }

  /** Resolve a file inside the run directory (never outside the workspace). */
  async function readArtifactText(runId, relPath, maxBytes = 256 * 1024) {
    if (!isValidRunId(runId)) return null;
    const ws = await loadWs();
    let abs = null;
    if (typeof ws.resolveArtifact === 'function') {
      try {
        abs = await ws.resolveArtifact(runId, relPath);
      } catch {
        return null;
      }
    } else {
      const runsDir = path.join(await home(), 'runs', runId);
      const candidate = path.resolve(runsDir, relPath);
      if (!candidate.startsWith(runsDir + path.sep)) return null;
      abs = candidate;
    }
    if (!abs || typeof abs !== 'string') return null;
    try {
      const stat = fs.statSync(abs);
      if (!stat.isFile()) return null;
      const fd = fs.openSync(abs, 'r');
      try {
        const len = Math.min(stat.size, maxBytes);
        const buf = Buffer.alloc(len);
        fs.readSync(fd, buf, 0, len, 0);
        return buf.toString('utf8');
      } finally {
        fs.closeSync(fd);
      }
    } catch {
      return null;
    }
  }

  /** Load the structured report for a run (inline on the run record, or report.json). */
  async function getReport(runId) {
    const run = await getRun(runId);
    if (!run) return { run: null, report: null };
    const ws = await loadWs();
    let report = run.report && typeof run.report === 'object' ? run.report : null;
    if (!report && typeof ws.readReport === 'function') {
      try {
        report = (await ws.readReport(runId)) || null;
      } catch {
        report = null;
      }
    }
    if (!report) {
      const text = await readArtifactText(runId, 'report.json', 4 * 1024 * 1024);
      if (text) {
        try {
          report = JSON.parse(text);
        } catch {
          report = null;
        }
      }
    }
    return { run, report };
  }

  return { home, readConfig, replaceConfigKey, listRuns, getRun, getReport, readArtifactText };
}
