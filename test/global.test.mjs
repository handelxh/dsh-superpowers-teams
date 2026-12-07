import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  blockingPipeline,
  clearRegistry,
  loadRegistry,
  registryPath,
  saveRegistry,
} from '../lib/global.js';

test('registryPath lands under the DSH home', () => {
  const path = registryPath('C:/fake-dsh-home');
  assert.equal(path.replace(/\\/g, '/'), 'C:/fake-dsh-home/superpowers-teams/active.json');
});

test('registry round-trips and clears', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'spt-global-'));
  const path = join(dir, 'active.json');
  assert.equal(await loadRegistry(path), undefined);
  await saveRegistry({ workspace: 'C:/ws-a', teamId: 't-1', stage: 'recon' }, path);
  const loaded = await loadRegistry(path);
  assert.equal(loaded.teamId, 't-1');
  assert.match(readFileSync(path, 'utf8'), /C:\/ws-a/);
  await clearRegistry(path);
  assert.equal(await loadRegistry(path), undefined);
  await clearRegistry(path); // clearing twice is fine
  rmSync(dir, { recursive: true, force: true });
});

test('a finished or deleted foreign pipeline never blocks', () => {
  const registry = { workspace: 'C:/ws-b', teamId: 't-2', stage: 'recon' };
  assert.equal(blockingPipeline(registry, { cwd: 'C:/ws-a', isActive: false }), undefined);
});

test('the same workspace never blocks itself', () => {
  const registry = { workspace: 'C:/ws-a', teamId: 't-3', stage: 'recon' };
  assert.equal(blockingPipeline(registry, { cwd: 'C:/ws-a', isActive: true }), undefined);
});

test('an active pipeline in another workspace blocks', () => {
  const registry = { workspace: 'C:/ws-b', teamId: 't-4', stage: 'options' };
  const blocked = blockingPipeline(registry, { cwd: 'C:/ws-a', isActive: true });
  assert.equal(blocked.teamId, 't-4');
});

test('malformed registries are ignored instead of throwing', () => {
  for (const registry of [undefined, null, {}, { workspace: 'C:/ws-b' }, { teamId: 't' }]) {
    assert.equal(blockingPipeline(registry, { cwd: 'C:/ws-a', isActive: true }), undefined);
  }
});
