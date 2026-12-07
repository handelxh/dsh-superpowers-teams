/**
 * Durable pipeline state under `<workspace>/<stateDir>/state.json`.
 *
 * One active pipeline per workspace. Writes are atomic (temp file + rename) so
 * a crash mid-write cannot leave a truncated state file.
 */

import { readFileSync, statSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';

export const DEFAULT_STATE_DIR = '.superpowers-teams';

/** In-process read-modify-write serialisation, keyed by workspace. */
const stateLocks = new Map();

export function withStateLock(key, fn) {
  const previous = stateLocks.get(key) ?? Promise.resolve();
  const run = previous.then(fn, fn);
  const settled = run.then(
    () => undefined,
    () => undefined,
  );
  stateLocks.set(key, settled);
  settled.then(() => {
    if (stateLocks.get(key) === settled) stateLocks.delete(key);
  });
  return run;
}

/** Whether a resolved path stays inside the workspace root. */
export function isInsideWorkspace(cwd, path) {
  const rel = relative(resolve(cwd), resolve(path));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

export function statePath(cwd, stateDir = DEFAULT_STATE_DIR) {
  return join(cwd, stateDir, 'state.json');
}

export async function loadState(cwd, stateDir = DEFAULT_STATE_DIR) {  const path = statePath(cwd, stateDir);
  try {
    const raw = await readFile(path, 'utf8');
    return JSON.parse(raw);
  } catch (error) {
    if (error && error.code === 'ENOENT') return undefined;
    throw new Error(
      `cannot read pipeline state ${path}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export async function saveState(cwd, state, stateDir = DEFAULT_STATE_DIR) {
  const dir = join(cwd, stateDir);
  await mkdir(dir, { recursive: true });
  const path = join(dir, 'state.json');
  const temp = `${path}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await writeFile(temp, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  await rename(temp, path);
  return path;
}

/** Resolve a stored artifact path against the workspace. */
export function resolveArtifactPath(cwd, path) {
  if (path === undefined || path === null || path === '') return '';
  return path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path) ? path : join(cwd, path);
}

/** Inspector used by gate validation; reads evidence files when asked. */
export function inspectFile(path, { read = true, limit = 1024 * 1024 } = {}) {
  try {
    const stat = statSync(path);
    if (!stat.isFile()) return { exists: false, size: 0 };
    if (!read) return { exists: true, size: stat.size };
    const buffer = readFileSync(path);
    return { exists: true, size: stat.size, text: buffer.subarray(0, limit).toString('utf8') };
  } catch {
    return { exists: false, size: 0 };
  }
}
