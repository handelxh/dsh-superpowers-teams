/**
 * Global progress snapshot for the 超级团队 panel.
 *
 * Pipeline state stays per workspace under `<cwd>/.superpowers-teams/`, but the
 * sidebar panel is global and has no workspace context. Every mutation also
 * mirrors the latest state to the DSH home, so one page can show "the current
 * team run" no matter which workspace started it.
 */

import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { STAGE_LABELS, STAGES } from './roles.js';
import { requiredSlots } from './gates.js';

export function snapshotPath(dshHome = process.env.DSH_HOME?.trim() || join(homedir(), '.dsh')) {
  return join(dshHome, 'superpowers-teams', 'status.json');
}

export async function writeSnapshot(snapshot, path = snapshotPath()) {
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.tmp-${process.pid}`;
  await writeFile(temp, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
  await rename(temp, path);
}

export async function readSnapshot(path = snapshotPath()) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return undefined;
  }
}

export async function clearSnapshot(path = snapshotPath()) {
  try {
    await unlink(path);
    return true;
  } catch (error) {
    if (error && error.code === 'ENOENT') return false;
    throw error;
  }
}

/** Pure projection for the panel: the snapshot plus what the current gate still needs. */
export function buildStatus(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') {
    return { active: false, stages: STAGES, stageLabels: STAGE_LABELS };
  }
  const stage = STAGES.includes(snapshot.stage) ? snapshot.stage : 'done';
  const artifacts =
    snapshot.artifacts && typeof snapshot.artifacts === 'object' ? snapshot.artifacts : {};
  const gates = snapshot.gates && typeof snapshot.gates === 'object' ? snapshot.gates : {};
  const requires = requiredSlots(stage, snapshot);
  const missing = requires.filter((slot) => !artifacts[slot]);
  const syncedAt = Date.parse(snapshot.syncedAt ?? '');
  const syncedAgoMs = Number.isFinite(syncedAt) ? Date.now() - syncedAt : undefined;
  return {
    ...snapshot,
    active: stage !== 'done',
    stale: stage !== 'done' && syncedAgoMs !== undefined && syncedAgoMs > 10 * 60 * 1000,
    syncedAgoMs,
    stages: STAGES,
    stageLabels: STAGE_LABELS,
    stage,
    artifacts,
    gates,
    gate: {
      name: stage,
      requires,
      missing,
      needsUserConfirm: stage === 'requirements' || stage === 'design',
      needsNote: stage === 'requirements',
    },
  };
}
