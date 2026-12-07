/**
 * Global (profile-wide) pipeline lock.
 *
 * The pipeline state itself stays per workspace, but only one workspace may
 * hold an unfinished pipeline at a time. The lock lives under the DSH home so
 * every workspace sees the same owner.
 */

import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export function registryPath(dshHome = process.env.DSH_HOME?.trim() || join(homedir(), '.dsh')) {
  return join(dshHome, 'superpowers-teams', 'active.json');
}

export async function loadRegistry(path = registryPath()) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error && error.code === 'ENOENT') return undefined;
    throw error;
  }
}

export async function saveRegistry(entry, path = registryPath()) {
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await writeFile(temp, `${JSON.stringify(entry, null, 2)}\n`, 'utf8');
  await rename(temp, path);
}

export async function clearRegistry(path = registryPath()) {
  try {
    await unlink(path);
  } catch (error) {
    if (error && error.code !== 'ENOENT') throw error;
  }
}

/**
 * Decide whether a registry entry blocks a new pipeline in `cwd`.
 *
 * Pure: the caller resolves whether the recorded pipeline is still active by
 * reading that workspace's state file. A stale entry (finished or deleted
 * state) never blocks, so a crashed run cannot lock the profile forever.
 */
export function blockingPipeline(registry, { cwd, isActive }) {
  if (!registry || typeof registry !== 'object') return undefined;
  if (typeof registry.workspace !== 'string' || typeof registry.teamId !== 'string') return undefined;
  if (registry.workspace === cwd) return undefined;
  if (isActive !== true) return undefined;
  return registry;
}
