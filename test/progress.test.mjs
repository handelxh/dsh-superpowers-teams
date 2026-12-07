import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildStatus, readSnapshot, writeSnapshot } from '../lib/progress.js';

test('buildStatus on an empty snapshot is inactive', () => {
  const status = buildStatus(undefined);
  assert.equal(status.active, false);
  assert.deepEqual(status.stages.slice(0, 3), ['requirements', 'recon', 'options']);
});

test('buildStatus computes missing evidence for the current gate', () => {
  const status = buildStatus({
    teamId: 't-1',
    topic: 'x',
    stage: 'design',
    artifacts: { design: { path: 'design.md', bytes: 10 } },
    gates: { recon: {}, options: {} },
    history: [],
  });
  assert.equal(status.active, true);
  assert.deepEqual(status.gate.requires, ['design', 'builder-check']);
  assert.deepEqual(status.gate.missing, ['builder-check']);
  assert.equal(status.gate.needsUserConfirm, true);
});

test('buildStatus marks a finished pipeline inactive', () => {
  const status = buildStatus({ stage: 'done', teamId: 't-2', artifacts: {}, gates: {} });
  assert.equal(status.active, false);
  assert.deepEqual(status.gate.missing, []);
});

test('buildStatus requires user confirmation on the requirements gate', () => {
  const status = buildStatus({
    teamId: 't-4',
    stage: 'requirements',
    artifacts: { requirements: { path: 'requirements.md', bytes: 20 } },
    gates: {},
    history: [],
  });
  assert.deepEqual(status.gate.requires, ['requirements']);
  assert.deepEqual(status.gate.missing, []);
  assert.equal(status.gate.needsUserConfirm, true);
});

test('buildStatus drops option-b from the options gate without a second fan-out role', () => {
  const status = buildStatus({
    teamId: 't-5',
    stage: 'options',
    roles: [{ name: 'optionist-a', enabled: true }, { name: 'optionist-b', enabled: false }],
    artifacts: { 'option-a': { path: 'option-a.md', bytes: 8 } },
    gates: {},
    history: [],
  });
  assert.deepEqual(status.gate.requires, ['option-a']);
  assert.deepEqual(status.gate.missing, []);
});

test('buildStatus exposes stage labels and flags a stale active snapshot', () => {
  const status = buildStatus({
    teamId: 't-stale',
    stage: 'recon',
    syncedAt: new Date(Date.now() - 11 * 60 * 1000).toISOString(),
    artifacts: {},
    gates: {},
  });
  assert.equal(status.stageLabels.recon, '侦察');
  assert.equal(status.stale, true);
  assert.ok(status.syncedAgoMs > 10 * 60 * 1000);

  const fresh = buildStatus({ teamId: 't-fresh', stage: 'recon', syncedAt: new Date().toISOString() });
  assert.equal(fresh.stale, false);
});

test('snapshot round-trips through an atomic file', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'spt-progress-'));
  const path = join(dir, 'status.json');
  assert.equal(await readSnapshot(path), undefined);
  await writeSnapshot({ teamId: 't-3', stage: 'recon' }, path);
  const read = await readSnapshot(path);
  assert.equal(read.teamId, 't-3');
  rmSync(dir, { recursive: true, force: true });
});
