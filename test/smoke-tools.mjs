/**
 * Tool-handler smoke test. Run with cwd = a scratch workspace and DSH_HOME set
 * to a scratch home so the real registry/snapshot are untouched:
 *   node test/smoke-tools.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cwd = process.cwd();
const { apply } = await import(new URL('../index.js', import.meta.url).href);

const tools = new Map();
const services = {
  tools: {
    register(tool) {
      tools.set(tool.name, tool);
      return () => {};
    },
  },
  systemPrompt: { section: () => ({}) },
};
const ctx = {
  effect(fn) {
    fn();
    return () => {};
  },
  get(name) {
    return services[name];
  },
  tools: services.tools,
  logger: { info() {}, warn() {} },
  fiber: {},
};

const role = (name, phase = 'brainstorm') => ({
  name,
  label: name,
  phase,
  provider: '',
  model: '',
  reasoningEffort: '',
  enabled: true,
  executionPrompt: name,
});

apply(ctx, {
  stateDir: '.spt-smoke',
  roles: [role('scout'), role('optionist-a'), role('optionist-b'), role('drafter'), role('builder-check')],
});

const run = (name, args = {}) => tools.get(name).execute(args, {});

async function expectError(promise, pattern) {
  try {
    await promise;
  } catch (error) {
    assert.match(String(error && error.message), pattern);
    return;
  }
  assert.fail(`expected error matching ${pattern}`);
}

const write = (name, text) => {
  const path = join(cwd, name);
  writeFileSync(path, text, 'utf8');
  return path;
};

write('requirements.md', '# 需求\n目标/范围/验收');
write('recon.md', '# recon');
write('option-a.md', '# A');
write('option-b.md', '# B');
write('design.md', '# design');
write('builder-check.md', 'findings');
write('plan.md', '# plan');

// 1. start
const started = await run('pipeline_start', { topic: 'smoke', mode: 'brainstorm' });
assert.equal(started.stage, 'requirements');
assert.equal(started.mode, 'brainstorm');
assert.ok(started.roles.length >= 5);
assert.equal(started.roles[0].route, '继承队长', 'route-less roles report inheritance');

// 2. evidence outside the workspace is refused
await expectError(
  run('pipeline_artifact', { slot: 'requirements', path: 'C:/Windows/win.ini' }),
  /inside the workspace/,
);

// 3. requirements gate: artifact first, then note required
await run('pipeline_artifact', { slot: 'requirements', path: 'requirements.md' });
await expectError(
  run('pipeline_gate', { gate: 'requirements', userConfirmed: true }),
  /note/,
);
const reqGate = await run('pipeline_gate', {
  gate: 'requirements',
  userConfirmed: true,
  note: '用户说：就按这个范围做',
});
assert.equal(reqGate.stage, 'recon');

// 4. walk the remaining gates
await run('pipeline_artifact', { slot: 'recon', path: 'recon.md' });
assert.equal((await run('pipeline_gate', { gate: 'recon' })).stage, 'options');

await run('pipeline_artifact', { slot: 'option-a', path: 'option-a.md' });
await run('pipeline_artifact', { slot: 'option-b', path: 'option-b.md' });
assert.equal((await run('pipeline_gate', { gate: 'options' })).stage, 'design');

await run('pipeline_artifact', { slot: 'design', path: 'design.md' });
await run('pipeline_artifact', { slot: 'builder-check', path: 'builder-check.md' });
assert.equal(
  (await run('pipeline_gate', { gate: 'design', userConfirmed: true })).stage,
  'plan',
);

await run('pipeline_artifact', { slot: 'plan', path: 'plan.md' });
const planGate = await run('pipeline_gate', { gate: 'plan' });
assert.equal(planGate.stage, 'done', 'brainstorm mode must finish after plan');

const finished = await run('pipeline_finish', { summary: 'smoke done' });
assert.ok(finished.finishedAt);

// 5. cancel path: start again, then cancel
const second = await run('pipeline_start', { topic: 'smoke-2' });
assert.equal(second.stage, 'requirements');
const cancelled = await run('pipeline_cancel', { reason: 'smoke cancel' });
assert.equal(cancelled.cancelled, true);
const status = await run('pipeline_status');
assert.equal(status.active, false);
assert.equal(status.roles.length, 5, 'status must report the snapshot roster');

// 6. snapshot was mirrored into the scratch DSH home
const snapshot = JSON.parse(
  readFileSync(join(process.env.DSH_HOME, 'superpowers-teams', 'status.json'), 'utf8'),
);
assert.ok(snapshot.teamId, 'snapshot written');

console.log('smoke ok', { teamId: started.teamId, snapshotStage: snapshot.stage });
