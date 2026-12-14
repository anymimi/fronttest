/**
 * Front Test read-only guard.
 *
 * Front Test is report-only: it never writes into the user's target project.
 * Every filesystem write performed by `src/` must target the Front Test
 * workspace (see workspace.mjs) or an explicit, user-requested export
 * directory that is verified to be outside the target project.
 */

import fs from 'node:fs';
import path from 'node:path';
import { getHome, isPathInside } from './workspace.mjs';

function makeError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

/**
 * Resolve symlinks for a path that may not exist yet by resolving its nearest
 * existing ancestor (e.g. macOS /tmp -> /private/tmp).
 */
export function realpathLoose(p) {
  let current = path.resolve(p);
  const tail = [];
  while (!fs.existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) break;
    tail.unshift(path.basename(current));
    current = parent;
  }
  let base = current;
  try {
    base = fs.realpathSync(current);
  } catch {
    // keep unresolved
  }
  return path.join(base, ...tail);
}

function inside(child, parent) {
  return isPathInside(path.resolve(child), path.resolve(parent))
    || isPathInside(realpathLoose(child), realpathLoose(parent));
}

/** Throws EOUTSIDEHOME unless `p` resolves inside the Front Test home. */
export function assertInsideHome(p) {
  const home = getHome();
  const resolved = path.resolve(p);
  if (!isPathInside(resolved, home) || !isPathInside(realpathLoose(resolved), realpathLoose(home))) {
    throw makeError('EOUTSIDEHOME', `Refusing to write outside the Front Test workspace (${home}): ${resolved}`);
  }
  return resolved;
}

/** Throws EINSIDETARGET when `p` resolves inside `targetDir` (symlink-aware). */
export function assertOutsideTarget(p, targetDir) {
  if (!targetDir) return path.resolve(p);
  const resolved = path.resolve(p);
  if (inside(resolved, targetDir)) {
    throw makeError('EINSIDETARGET', `Refusing to write inside the target project (${path.resolve(targetDir)}): ${resolved}`);
  }
  return resolved;
}

/**
 * The workspace home must not live inside the project being scanned,
 * otherwise run artifacts would be written into the target.
 */
export function assertHomeOutsideTarget(targetDir) {
  const home = getHome();
  if (inside(home, targetDir)) {
    throw makeError('EINSIDETARGET', `FRONT_TEST_HOME (${home}) must not be inside the target project (${path.resolve(targetDir)})`);
  }
  return home;
}

/** Validate a user-supplied `--out` export directory. */
export function resolveExportDir(outDir, targetDir) {
  if (typeof outDir !== 'string' || outDir.trim() === '') {
    throw makeError('EINVALIDARG', '--out requires a directory path');
  }
  return assertOutsideTarget(path.resolve(outDir), targetDir);
}

/**
 * Copy files (absolute source paths inside the workspace) into a validated
 * export directory, preserving relative names. Returns written paths.
 * @param {string} exportDir validated with resolveExportDir()
 * @param {{absPath: string, relPath: string}[]} files
 * @param {string|null} targetDir target project (re-checked defensively)
 */
export function exportFiles(exportDir, files, targetDir) {
  const dest = assertOutsideTarget(exportDir, targetDir);
  const written = [];
  for (const file of files) {
    assertInsideHome(file.absPath);
    const out = path.resolve(dest, file.relPath);
    if (!isPathInside(out, dest)) {
      throw makeError('EPATHTRAVERSAL', `Invalid export path: ${file.relPath}`);
    }
    assertOutsideTarget(out, targetDir);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.copyFileSync(file.absPath, out);
    written.push(out);
  }
  return written;
}
