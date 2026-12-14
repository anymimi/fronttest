/**
 * Front Test workspace — persistent run state store.
 *
 * All Front Test outputs live under the workspace home (never inside the
 * user's target project):
 *
 *   <home>/config.json              user settings (mode 0600)
 *   <home>/runs/<runId>/run.json    run record (schemaVersion 1)
 *   <home>/runs/<runId>/...         run artifacts (reports, screenshots)
 *
 * <home> = $FRONT_TEST_HOME || ~/.front-test (resolved at call time).
 *
 * All functions are synchronous (safe to `await`).
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const SCHEMA_VERSION = 1;
export const DEFAULT_RETENTION_KEEP = 50;
export const RUN_TYPES = Object.freeze(['url', 'project']);
export const RUN_STATUSES = Object.freeze(['queued', 'running', 'passed', 'failed', 'error', 'cancelled']);
export const TERMINAL_STATUSES = Object.freeze(['passed', 'failed', 'error', 'cancelled']);

const TRANSITIONS = Object.freeze({
  queued: ['running', 'cancelled'],
  running: ['passed', 'failed', 'error', 'cancelled'],
  passed: [],
  failed: [],
  error: [],
  cancelled: [],
});

const RUN_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

const DEFAULT_CONFIG = Object.freeze({
  schemaVersion: SCHEMA_VERSION,
  lang: null,
  retention: { keep: DEFAULT_RETENTION_KEEP },
});

function makeError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

/* ------------------------------------------------------------------ */
/* Paths                                                               */
/* ------------------------------------------------------------------ */

export function getHome() {
  const fromEnv = process.env.FRONT_TEST_HOME;
  return path.resolve(fromEnv && fromEnv.trim() ? fromEnv.trim() : path.join(os.homedir(), '.front-test'));
}

export function runsRoot() {
  return path.join(getHome(), 'runs');
}

export function configPath() {
  return path.join(getHome(), 'config.json');
}

export function isValidRunId(id) {
  return typeof id === 'string' && RUN_ID_PATTERN.test(id);
}

function assertRunId(id) {
  if (!isValidRunId(id)) {
    throw makeError('EINVALIDRUNID', `Invalid run id: ${String(id)}`);
  }
}

export function runDir(id) {
  assertRunId(id);
  return path.join(runsRoot(), id);
}

function runFile(id) {
  return path.join(runDir(id), 'run.json');
}

/** Returns true when `child` is `parent` or located inside it. */
export function isPathInside(child, parent) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/* ------------------------------------------------------------------ */
/* Low-level atomic IO (only ever inside <home>)                       */
/* ------------------------------------------------------------------ */

function assertInHome(target) {
  if (!isPathInside(target, getHome())) {
    throw makeError('EOUTSIDEHOME', `Refusing to write outside the Front Test workspace: ${target}`);
  }
}

function atomicWrite(filePath, data, mode) {
  assertInHome(filePath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmp, data, mode === undefined ? undefined : { mode });
    if (mode !== undefined) fs.chmodSync(tmp, mode);
    fs.renameSync(tmp, filePath);
  } catch (error) {
    fs.rmSync(tmp, { force: true });
    throw error;
  }
}

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    if (error && error.code === 'ENOENT') return null;
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

function writeRunRecord(run) {
  atomicWrite(runFile(run.id), `${JSON.stringify(run, null, 2)}\n`);
  return run;
}

/* ------------------------------------------------------------------ */
/* Runs                                                                */
/* ------------------------------------------------------------------ */

function newRunId(type) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+$/, '').replace('T', '-');
  return `${stamp}-${type}-${crypto.randomBytes(3).toString('hex')}`;
}

/**
 * Create a new run in `queued` state.
 * @param {{type: 'url'|'project', target: string, options?: object, lang?: string}} input
 */
export function createRun({ type, target, options = {}, lang = 'en' } = {}) {
  if (!RUN_TYPES.includes(type)) {
    throw makeError('EINVALIDTYPE', `Invalid run type: ${String(type)}`);
  }
  if (typeof target !== 'string' || target.trim() === '') {
    throw makeError('EINVALIDTARGET', 'Run target must be a non-empty string');
  }
  let id = newRunId(type);
  while (fs.existsSync(path.join(runsRoot(), id))) id = newRunId(type);
  const run = {
    schemaVersion: SCHEMA_VERSION,
    id,
    type,
    target,
    options: { ...options },
    lang,
    status: 'queued',
    createdAt: new Date().toISOString(),
    startedAt: null,
    finishedAt: null,
    durationMs: null,
    summary: null,
    error: null,
    artifacts: [],
  };
  return writeRunRecord(run);
}

/** Returns the run record or null when it does not exist / id is invalid. */
export function getRun(id) {
  if (!isValidRunId(id)) return null;
  return readJson(runFile(id));
}

function requireRun(id) {
  const run = getRun(id);
  if (!run) throw makeError('ENORUN', `Run not found: ${String(id)}`);
  return run;
}

/** List runs, newest first. */
export function listRuns({ limit, status, type } = {}) {
  let entries = [];
  try {
    entries = fs.readdirSync(runsRoot(), { withFileTypes: true });
  } catch (error) {
    if (error && error.code === 'ENOENT') return [];
    throw error;
  }
  const statuses = status ? (Array.isArray(status) ? status : [status]) : null;
  let runs = entries
    .filter((entry) => entry.isDirectory() && isValidRunId(entry.name))
    .map((entry) => getRun(entry.name))
    .filter(Boolean)
    .filter((run) => (statuses ? statuses.includes(run.status) : true))
    .filter((run) => (type ? run.type === type : true))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)) || String(b.id).localeCompare(String(a.id)));
  if (Number.isInteger(limit) && limit >= 0) runs = runs.slice(0, limit);
  return runs;
}

export function canTransition(from, to) {
  return Boolean(TRANSITIONS[from] && TRANSITIONS[from].includes(to));
}

const PROTECTED_FIELDS = new Set(['schemaVersion', 'id', 'type', 'status', 'createdAt', 'artifacts']);

function applyPatch(run, patch) {
  if (!patch) return run;
  for (const [key, value] of Object.entries(patch)) {
    if (PROTECTED_FIELDS.has(key)) continue;
    run[key] = value;
  }
  return run;
}

/**
 * Transition a run to `next`. Illegal transitions throw (code EILLEGALTRANSITION).
 * Sets startedAt on `running`; finishedAt + durationMs on terminal states.
 */
export function transitionRun(id, next, patch = {}) {
  const run = requireRun(id);
  if (!RUN_STATUSES.includes(next)) {
    throw makeError('EINVALIDSTATUS', `Invalid run status: ${String(next)}`);
  }
  if (!canTransition(run.status, next)) {
    throw makeError('EILLEGALTRANSITION', `Illegal run transition: ${run.status} -> ${next}`);
  }
  applyPatch(run, patch);
  const now = new Date();
  if (next === 'running') run.startedAt = now.toISOString();
  if (TERMINAL_STATUSES.includes(next)) {
    run.finishedAt = now.toISOString();
    const start = Date.parse(run.startedAt || run.createdAt);
    run.durationMs = Number.isFinite(start) ? Math.max(0, now.getTime() - start) : null;
  }
  run.status = next;
  return writeRunRecord(run);
}

/** Merge `patch` into a run without changing its status (status/id/etc. are ignored). */
export function updateRun(id, patch = {}) {
  const run = requireRun(id);
  applyPatch(run, patch);
  return writeRunRecord(run);
}

/* ------------------------------------------------------------------ */
/* Artifacts                                                           */
/* ------------------------------------------------------------------ */

/**
 * Resolve `relPath` inside the run dir. Throws code EPATHTRAVERSAL if the
 * path escapes the run dir (absolute paths, `..`, NUL bytes, symlinks out).
 * Does not require the file to exist.
 */
export function resolveArtifact(id, relPath) {
  const base = runDir(id);
  if (typeof relPath !== 'string' || relPath === '' || relPath.includes('\0')) {
    throw makeError('EPATHTRAVERSAL', 'Invalid artifact path');
  }
  const normalized = relPath.replace(/\\/g, '/');
  if (path.isAbsolute(normalized) || /^[A-Za-z]:/.test(normalized)) {
    throw makeError('EPATHTRAVERSAL', `Artifact path must be relative: ${relPath}`);
  }
  const resolved = path.resolve(base, normalized);
  if (resolved === base || !isPathInside(resolved, base)) {
    throw makeError('EPATHTRAVERSAL', `Artifact path escapes run directory: ${relPath}`);
  }
  if (fs.existsSync(base)) {
    const realBase = fs.realpathSync(base);
    let probe = resolved;
    while (!fs.existsSync(probe)) {
      const parent = path.dirname(probe);
      if (parent === probe) break;
      probe = parent;
    }
    if (fs.existsSync(probe)) {
      const realProbe = fs.realpathSync(probe);
      if (!isPathInside(realProbe, realBase)) {
        throw makeError('EPATHTRAVERSAL', `Artifact path escapes run directory: ${relPath}`);
      }
    }
  }
  return resolved;
}

const CONTENT_TYPES = {
  '.json': 'application/json',
  '.md': 'text/markdown; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.ts': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webm': 'video/webm',
};

export function contentTypeFor(filePath) {
  return CONTENT_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

/**
 * Write an artifact into the run dir and register it in run.artifacts.
 * @returns {{path: string, absPath: string, size: number, contentType: string}}
 */
export function writeArtifact(id, relPath, data) {
  requireRun(id);
  const absPath = resolveArtifact(id, relPath);
  if (path.basename(absPath) === 'run.json' && path.dirname(absPath) === runDir(id)) {
    throw makeError('EPATHTRAVERSAL', 'run.json is reserved');
  }
  const payload = typeof data === 'string' || Buffer.isBuffer(data) || data instanceof Uint8Array
    ? data
    : `${JSON.stringify(data, null, 2)}\n`;
  atomicWrite(absPath, payload);
  return registerArtifact(id, path.relative(runDir(id), absPath));
}

/** Register a file that already exists inside the run dir (e.g. screenshots). */
export function registerArtifact(id, relPath) {
  const absPath = resolveArtifact(id, relPath);
  const rel = path.relative(runDir(id), absPath).split(path.sep).join('/');
  const size = fs.statSync(absPath).size;
  const entry = { path: rel, size, contentType: contentTypeFor(absPath) };
  const run = requireRun(id);
  run.artifacts = (run.artifacts || []).filter((item) => item.path !== rel);
  run.artifacts.push(entry);
  writeRunRecord(run);
  return { ...entry, absPath };
}

/* ------------------------------------------------------------------ */
/* Deletion & retention                                                */
/* ------------------------------------------------------------------ */

/** Delete a run directory. Returns true when something was removed. */
export function deleteRun(id) {
  const dir = runDir(id);
  if (!fs.existsSync(dir)) return false;
  assertInHome(dir);
  fs.rmSync(dir, { recursive: true, force: true });
  return true;
}

/**
 * Remove old runs. Active runs (queued/running) are never removed unless `all`.
 * - all: delete every run
 * - olderThanDays: delete runs created more than N days ago
 * - keep: keep only the newest N runs (default: config.retention.keep ?? 50)
 * @returns {{deleted: string[], kept: number}}
 */
export function cleanRuns({ all = false, olderThanDays, keep } = {}) {
  const runs = listRuns();
  const deleted = [];
  if (all) {
    for (const run of runs) if (deleteRun(run.id)) deleted.push(run.id);
    return { deleted, kept: 0 };
  }
  const isActive = (run) => run.status === 'queued' || run.status === 'running';
  const toDelete = new Set();
  if (olderThanDays !== undefined && olderThanDays !== null) {
    const days = Number(olderThanDays);
    if (!Number.isFinite(days) || days < 0) throw makeError('EINVALIDARG', 'olderThanDays must be >= 0');
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    for (const run of runs) {
      if (!isActive(run) && Date.parse(run.createdAt) < cutoff) toDelete.add(run.id);
    }
  }
  const useKeep = keep !== undefined && keep !== null ? Number(keep) : olderThanDays === undefined || olderThanDays === null
    ? Number(readConfig().retention?.keep ?? DEFAULT_RETENTION_KEEP)
    : null;
  if (useKeep !== null) {
    if (!Number.isInteger(useKeep) || useKeep < 0) throw makeError('EINVALIDARG', 'keep must be an integer >= 0');
    runs.slice(useKeep).forEach((run) => {
      if (!isActive(run)) toDelete.add(run.id);
    });
  }
  for (const id of toDelete) if (deleteRun(id)) deleted.push(id);
  return { deleted, kept: runs.length - deleted.length };
}

/* ------------------------------------------------------------------ */
/* Config                                                              */
/* ------------------------------------------------------------------ */

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Read <home>/config.json merged over defaults. */
export function readConfig() {
  const stored = readJson(configPath());
  const base = structuredClone(DEFAULT_CONFIG);
  if (!isPlainObject(stored)) return base;
  for (const [key, value] of Object.entries(stored)) {
    base[key] = isPlainObject(value) && isPlainObject(base[key]) ? { ...base[key], ...value } : value;
  }
  return base;
}

/**
 * Merge `patch` into the config (one level deep for plain objects; a value of
 * `undefined` removes the key) and persist with mode 0600. Returns the result.
 */
export function writeConfig(patch = {}) {
  if (!isPlainObject(patch)) throw makeError('EINVALIDARG', 'config patch must be an object');
  const current = readConfig();
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) {
      delete current[key];
    } else if (isPlainObject(value) && isPlainObject(current[key])) {
      current[key] = { ...current[key], ...value };
    } else {
      current[key] = value;
    }
  }
  current.schemaVersion = SCHEMA_VERSION;
  atomicWrite(configPath(), `${JSON.stringify(current, null, 2)}\n`, 0o600);
  return current;
}
