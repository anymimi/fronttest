#!/usr/bin/env node
/**
 * Budget-Capped Browser Diagnosis Wrapper
 *
 * Enforces hard per-session caps for last-resort browser diagnosis:
 * - Max steps: 10 (default)
 * - Max snapshots: 2 (default)
 * - Once exceeded: refuses execution, prints structured `UNVERIFIED` / `未驗證` report,
 *   and exits non-zero (code 2). Never auto-retries.
 *
 * Usage:
 *   node scripts/playwright-diagnose.mjs --session diag-1 -- open http://localhost:5173
 *   node scripts/playwright-diagnose.mjs --session diag-1 --dry-run -- snapshot
 *   node scripts/playwright-diagnose.mjs --session diag-1 --status
 *   node scripts/playwright-diagnose.mjs --session diag-1 --reset
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DEFAULT_MAX_STEPS = 10;
const DEFAULT_MAX_SNAPSHOTS = 2;
const STATE_DIR = path.join(os.tmpdir(), 'front-test-playwright-diagnose');
const SNAPSHOT_TOKEN_RE = /^(snapshot|screenshot|--snapshot|--screenshot|aria-snapshot)$/i;

function sanitizeSessionId(raw) {
  const cleaned = String(raw || 'default').replace(/[^a-zA-Z0-9._-]/g, '_');
  return cleaned.length > 0 ? cleaned.slice(0, 64) : 'default';
}

function parsePositiveInt(value, flagName) {
  const parsed = Number.parseInt(String(value), 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    console.error(`[ERROR] ${flagName} must be a positive integer, got: ${value}`);
    process.exit(1);
  }
  return parsed;
}

function printHelp() {
  console.log(`Usage: node scripts/playwright-diagnose.mjs [options] [-- <playwright-cli args...>]

Options:
  --session <id>          Diagnosis session identifier (default: "default")
  --max-steps <n>         Maximum allowed steps per session (default: ${DEFAULT_MAX_STEPS})
  --max-snapshots <n>     Maximum allowed snapshots per session (default: ${DEFAULT_MAX_SNAPSHOTS})
  --snapshot              Count this invocation as a page snapshot (auto-detected for snapshot/screenshot args)
  --dry-run               Validate & update budget without executing playwright-cli
  --status                Show current session budget status without incrementing counters
  --reset                 Remove saved state for the specified session
  -h, --help              Show this help message
`);
}

function parseArgs(argv) {
  const opts = {
    session: 'default',
    maxSteps: DEFAULT_MAX_STEPS,
    maxSnapshots: DEFAULT_MAX_SNAPSHOTS,
    forceSnapshot: false,
    dryRun: false,
    status: false,
    reset: false,
    help: false,
    forwardedArgs: [],
  };

  let forwarding = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (forwarding) {
      opts.forwardedArgs.push(arg);
      continue;
    }
    if (arg === '--') {
      forwarding = true;
      continue;
    }
    if (arg === '-h' || arg === '--help') {
      opts.help = true;
    } else if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--status') {
      opts.status = true;
    } else if (arg === '--reset') {
      opts.reset = true;
    } else if (arg === '--snapshot') {
      opts.forceSnapshot = true;
    } else if (arg === '--session' && argv[i + 1]) {
      opts.session = argv[i + 1];
      i += 1;
    } else if (arg === '--max-steps' && argv[i + 1]) {
      opts.maxSteps = parsePositiveInt(argv[i + 1], '--max-steps');
      i += 1;
    } else if (arg === '--max-snapshots' && argv[i + 1]) {
      opts.maxSnapshots = parsePositiveInt(argv[i + 1], '--max-snapshots');
      i += 1;
    } else {
      opts.forwardedArgs.push(arg);
    }
  }

  return opts;
}

function getStatePath(sessionId) {
  return path.join(STATE_DIR, `${sanitizeSessionId(sessionId)}.json`);
}

function loadState(sessionId, maxSteps, maxSnapshots) {
  const filePath = getStatePath(sessionId);
  if (fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      return {
        session: sanitizeSessionId(sessionId),
        steps: Number(parsed.steps) || 0,
        snapshots: Number(parsed.snapshots) || 0,
        maxSteps,
        maxSnapshots,
        exhausted: Boolean(parsed.exhausted),
        reason: parsed.reason || null,
        history: Array.isArray(parsed.history) ? parsed.history : [],
      };
    } catch {
      // Fall through to clean state if corrupted
    }
  }
  return {
    session: sanitizeSessionId(sessionId),
    steps: 0,
    snapshots: 0,
    maxSteps,
    maxSnapshots,
    exhausted: false,
    reason: null,
    history: [],
  };
}

function saveState(state) {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  const filePath = getStatePath(state.session);
  fs.writeFileSync(
    filePath,
    `${JSON.stringify({ ...state, updatedAt: new Date().toISOString() }, null, 2)}\n`,
    'utf8',
  );
  return filePath;
}

function isSnapshotInvocation(opts) {
  if (opts.forceSnapshot) return true;
  return opts.forwardedArgs.some((token) => SNAPSHOT_TOKEN_RE.test(token));
}

function emitUnverifiedReport(state, reason) {
  const report = {
    status: 'UNVERIFIED',
    label: '未驗證',
    session: state.session,
    steps: state.steps,
    maxSteps: state.maxSteps,
    snapshots: state.snapshots,
    maxSnapshots: state.maxSnapshots,
    reason,
    action: 'STOP_DO_NOT_RETRY',
    message: '診斷已達硬上限，立即停止並標記為「未驗證」，嚴禁自動重試或另開迴圈。',
  };
  console.error(JSON.stringify(report, null, 2));
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    process.exit(0);
  }

  const safeSession = sanitizeSessionId(opts.session);
  const statePath = getStatePath(safeSession);

  if (opts.reset) {
    if (fs.existsSync(statePath)) {
      fs.unlinkSync(statePath);
    }
    console.log(
      JSON.stringify({ status: 'RESET', session: safeSession, statePath }, null, 2),
    );
    process.exit(0);
  }

  const state = loadState(safeSession, opts.maxSteps, opts.maxSnapshots);

  if (opts.status) {
    console.log(
      JSON.stringify(
        {
          status: state.exhausted ? 'UNVERIFIED' : 'OK',
          label: state.exhausted ? '未驗證' : '進行中',
          session: state.session,
          steps: state.steps,
          maxSteps: state.maxSteps,
          remainingSteps: Math.max(0, state.maxSteps - state.steps),
          snapshots: state.snapshots,
          maxSnapshots: state.maxSnapshots,
          remainingSnapshots: Math.max(0, state.maxSnapshots - state.snapshots),
          exhausted: state.exhausted,
          reason: state.reason,
          statePath,
        },
        null,
        2,
      ),
    );
    process.exit(state.exhausted ? 2 : 0);
  }

  const countsAsSnapshot = isSnapshotInvocation(opts);
  const nextSteps = state.steps + 1;
  const nextSnapshots = state.snapshots + (countsAsSnapshot ? 1 : 0);

  if (state.exhausted) {
    emitUnverifiedReport(state, state.reason || 'SESSION_ALREADY_EXHAUSTED');
    process.exit(2);
  }

  if (nextSteps > state.maxSteps) {
    state.exhausted = true;
    state.reason = `MAX_STEPS_EXCEEDED (${nextSteps}/${state.maxSteps})`;
    saveState(state);
    emitUnverifiedReport(state, state.reason);
    process.exit(2);
  }

  if (nextSnapshots > state.maxSnapshots) {
    state.exhausted = true;
    state.reason = `MAX_SNAPSHOTS_EXCEEDED (${nextSnapshots}/${state.maxSnapshots})`;
    saveState(state);
    emitUnverifiedReport(state, state.reason);
    process.exit(2);
  }

  state.steps = nextSteps;
  state.snapshots = nextSnapshots;
  state.history.push({
    at: new Date().toISOString(),
    step: nextSteps,
    snapshot: countsAsSnapshot,
    dryRun: opts.dryRun,
    args: opts.forwardedArgs,
  });
  saveState(state);

  if (opts.dryRun || opts.forwardedArgs.length === 0) {
    console.log(
      JSON.stringify(
        {
          status: 'OK',
          mode: opts.dryRun ? 'dry-run' : 'budget-only',
          session: state.session,
          steps: state.steps,
          maxSteps: state.maxSteps,
          remainingSteps: state.maxSteps - state.steps,
          snapshots: state.snapshots,
          maxSnapshots: state.maxSnapshots,
          remainingSnapshots: state.maxSnapshots - state.snapshots,
          snapshotCounted: countsAsSnapshot,
          forwardedArgs: opts.forwardedArgs,
          statePath,
        },
        null,
        2,
      ),
    );
    process.exit(0);
  }

  const result = spawnSync('playwright-cli', opts.forwardedArgs, {
    stdio: 'inherit',
  });

  if (result.error) {
    if (result.error.code === 'ENOENT') {
      console.error(
        '[ERROR] playwright-cli not found in PATH. Install it or run with --dry-run to test budget enforcement.',
      );
      process.exit(127);
    }
    console.error(`[ERROR] Failed to execute playwright-cli: ${result.error.message}`);
    process.exit(1);
  }

  process.exit(result.status ?? 1);
}

main();
