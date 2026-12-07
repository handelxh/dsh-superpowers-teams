import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkGate, describeGate, nextStage } from '../lib/gates.js';
import { inspectFile } from '../lib/state.js';

const dir = mkdtempSync(join(tmpdir(), 'spt-gates-'));
const file = (name, content) => {
  const path = join(dir, name);
  writeFileSync(path, content, 'utf8');
  return path;
};

const recon = file('recon.md', '# recon\nfacts');
const requirements = file('requirements.md', '# 需求\n目标/范围/验收');
const optionA = file('option-a.md', '# option A');
const optionB = file('option-b.md', '# option B');
const design = file('design.md', '# design');
const builder = file('builder-check.md', 'findings');
const plan = file('plan.md', '# plan');
const reviewPass = file('review-pass.md', 'VERDICT: pass\n');
const reviewFail = file('review-fail.md', 'VERDICT: needs_revision\n');
const integration = file('integration.md', '# integrated');
const empty = file('empty.md', '');

function state(stage, artifacts = {}, roles) {
  return { stage, artifacts, ...(roles ? { roles } : {}) };
}

function artifactsOf(entries) {
  return Object.fromEntries(entries.map(([slot, path]) => [slot, { path }]));
}

const inspect = (path) => inspectFile(path);

test('nextStage walks the gate order and ends at done', () => {
  assert.equal(nextStage('requirements'), 'recon');
  assert.equal(nextStage('recon'), 'options');
  assert.equal(nextStage('options'), 'design');
  assert.equal(nextStage('design'), 'plan');
  assert.equal(nextStage('plan'), 'implement');
  assert.equal(nextStage('implement'), 'integration');
  assert.equal(nextStage('integration'), 'done');
  assert.equal(nextStage('unknown'), undefined);
});

test('brainstorm mode finishes right after the plan gate', () => {
  assert.equal(nextStage('plan', { mode: 'brainstorm' }), 'done');
  assert.equal(nextStage('plan', { mode: 'full' }), 'implement');
  const result = checkGate({
    gate: 'plan',
    state: { stage: 'plan', mode: 'brainstorm', artifacts: artifactsOf([['plan', plan]]) },
    inspect,
  });
  assert.equal(result.ok, true);
  assert.equal(result.next, 'done');
});

test('a gate rejects when it is not the current stage', () => {
  const result = checkGate({ gate: 'options', state: state('recon'), inspect });
  assert.equal(result.ok, false);
  assert.match(result.problems[0], /not the current stage/);
});

test('recon gate rejects a missing artifact', () => {
  const result = checkGate({ gate: 'recon', state: state('recon'), inspect });
  assert.equal(result.ok, false);
  assert.match(result.problems[0], /missing artifact slot "recon"/);
});

test('recon gate rejects an empty artifact and passes a non-empty one', () => {
  const failed = checkGate({
    gate: 'recon',
    state: state('recon', artifactsOf([['recon', empty]])),
    inspect,
  });
  assert.equal(failed.ok, false);
  assert.match(failed.problems[0], /is empty/);

  const passed = checkGate({
    gate: 'recon',
    state: state('recon', artifactsOf([['recon', recon]])),
    inspect,
  });
  assert.equal(passed.ok, true);
  assert.equal(passed.next, 'options');
});

test('requirements gate needs the artifact, user confirmation and a quoted note', () => {
  const missing = checkGate({
    gate: 'requirements',
    state: state('requirements'),
    userConfirmed: true,
    note: '用户说：就按这个范围做',
    inspect,
  });
  assert.equal(missing.ok, false);
  assert.match(missing.problems[0], /missing artifact slot "requirements"/);

  const unconfirmed = checkGate({
    gate: 'requirements',
    state: state('requirements', artifactsOf([['requirements', requirements]])),
    note: '用户说：就按这个范围做',
    inspect,
  });
  assert.equal(unconfirmed.ok, false);
  assert.match(unconfirmed.problems[0], /userConfirmed/);

  const noNote = checkGate({
    gate: 'requirements',
    state: state('requirements', artifactsOf([['requirements', requirements]])),
    userConfirmed: true,
    inspect,
  });
  assert.equal(noNote.ok, false);
  assert.match(noNote.problems[0], /note/);

  const confirmed = checkGate({
    gate: 'requirements',
    state: state('requirements', artifactsOf([['requirements', requirements]])),
    userConfirmed: true,
    note: '用户说：就按这个范围做',
    inspect,
  });
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.next, 'recon');
});

test('options gate needs both diverging artifacts', () => {
  const bothRoles = [{ name: 'optionist-a', enabled: true }, { name: 'optionist-b', enabled: true }];
  const onlyA = checkGate({
    gate: 'options',
    state: state('options', artifactsOf([['option-a', optionA]]), bothRoles),
    inspect,
  });
  assert.equal(onlyA.ok, false);
  assert.match(onlyA.problems[0], /option-b/);

  const both = checkGate({
    gate: 'options',
    state: state('options', artifactsOf([
      ['option-a', optionA],
      ['option-b', optionB],
    ]), bothRoles),
    inspect,
  });
  assert.equal(both.ok, true);
});

test('options gate drops option-b when the second fan-out role is disabled', () => {
  const singleRole = [{ name: 'optionist-a', enabled: true }, { name: 'optionist-b', enabled: false }];
  const onlyA = checkGate({
    gate: 'options',
    state: state('options', artifactsOf([['option-a', optionA]]), singleRole),
    inspect,
  });
  assert.equal(onlyA.ok, true);
  assert.equal(onlyA.next, 'design');
});

test('design gate requires explicit user confirmation', () => {
  const artifacts = artifactsOf([
    ['design', design],
    ['builder-check', builder],
  ]);
  const noConfirm = checkGate({ gate: 'design', state: state('design', artifacts), inspect });
  assert.equal(noConfirm.ok, false);
  assert.match(noConfirm.problems[0], /userConfirmed/);

  const confirmed = checkGate({
    gate: 'design',
    state: state('design', artifacts),
    userConfirmed: true,
    inspect,
  });
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.next, 'plan');
});

test('implement gate requires a passing review verdict', () => {
  const failing = checkGate({
    gate: 'implement',
    state: state('implement', artifactsOf([['review', reviewFail]])),
    inspect,
  });
  assert.equal(failing.ok, false);
  assert.match(failing.problems.join('\n'), /needs_revision/);

  const passing = checkGate({
    gate: 'implement',
    state: state('implement', artifactsOf([['review', reviewPass]])),
    inspect,
  });
  assert.equal(passing.ok, true);
  assert.equal(passing.next, 'integration');
});

test('integration gate advances to done', () => {
  const result = checkGate({
    gate: 'integration',
    state: state('integration', artifactsOf([['integration', integration]])),
    inspect,
  });
  assert.equal(result.ok, true);
  assert.equal(result.next, 'done');
});

test('describeGate names the required slots', () => {
  assert.match(describeGate('requirements'), /requirements, plus|requirements; plus userConfirmed/);
  assert.match(
    describeGate('options', { roles: [{ name: 'optionist-b', enabled: true }] }),
    /option-a, option-b/,
  );
  assert.match(describeGate('options'), /option-a(?!.*option-b)/);
  assert.match(describeGate('design'), /userConfirmed/);
  assert.match(describeGate('implement'), /VERDICT: pass/);
});
