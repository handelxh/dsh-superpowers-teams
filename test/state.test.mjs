import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspectFile, isInsideWorkspace, loadState, resolveArtifactPath, saveState, withStateLock } from '../lib/state.js';

test('relative artifact paths resolve against the workspace', () => {
  const resolved = resolveArtifactPath('C:/ws', 'evidence/recon.md');
  assert.equal(resolved.replace(/\\/g, '/'), 'C:/ws/evidence/recon.md');
});

test('Windows absolute paths with spaces are kept intact', () => {
  const absolute = 'C:\\Program Files\\team work\\recon.md';
  assert.equal(resolveArtifactPath('C:/ws', absolute), absolute);
});

test('state json is BOM-free, atomic and round-trips', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'spt-state-'));
  await saveState(dir, { teamId: 't-9', stage: 'recon', artifacts: {} }, '.spt');
  const bytes = readFileSync(join(dir, '.spt', 'state.json'));
  assert.notEqual(bytes[0], 0xef, 'must not start with a UTF-8 BOM');
  assert.equal(bytes[0], 0x7b, 'must start with "{"');
  const loaded = await loadState(dir, '.spt');
  assert.equal(loaded.teamId, 't-9');
  rmSync(dir, { recursive: true, force: true });
});

test('isInsideWorkspace rejects escapes and accepts nested paths', () => {
  const root = join(tmpdir(), 'spt-ws');
  assert.equal(isInsideWorkspace(root, join(root, 'a', 'b.md')), true);
  assert.equal(isInsideWorkspace(root, root), true);
  assert.equal(isInsideWorkspace(root, join(root, '..', 'outside.md')), false);
});

test('withStateLock serialises concurrent read-modify-write', async () => {
  let value = 0;
  await Promise.all(
    Array.from({ length: 20 }, () =>
      withStateLock('same-key', async () => {
        const current = value;
        await new Promise((resolve) => setTimeout(resolve, 1));
        value = current + 1;
      }),
    ),
  );
  assert.equal(value, 20);
});

test('inspectFile reads past the old 64KB window', () => {
  const dir = mkdtempSync(join(tmpdir(), 'spt-big-'));
  const file = join(dir, 'review.md');
  writeFileSync(file, `${'x'.repeat(70 * 1024)}\nVERDICT: pass\n`, 'utf8');
  const info = inspectFile(file);
  assert.equal(info.exists, true);
  assert.match(info.text, /VERDICT: pass/);
  rmSync(dir, { recursive: true, force: true });
});

test('inspectFile distinguishes missing, empty and non-empty files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'spt-inspect-'));
  const missing = join(dir, 'missing.md');
  const empty = join(dir, 'empty.md');
  const filled = join(dir, 'filled.md');
  writeFileSync(empty, '', 'utf8');
  writeFileSync(filled, 'facts', 'utf8');
  assert.equal(inspectFile(missing).exists, false);
  assert.equal(inspectFile(empty).size, 0);
  assert.equal(inspectFile(filled).text, 'facts');
  rmSync(dir, { recursive: true, force: true });
});
