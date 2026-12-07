import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ROLES,
  buildPromptSection,
  normalizeRoles,
  roleRouteText,
  rolesForPhase,
  rolesTableText,
  withFallbackRoute,
} from '../lib/roles.js';

test('default roster has 5 brainstorming and 6 coding roles with unique names', () => {
  assert.equal(DEFAULT_ROLES.length, 11);
  assert.equal(DEFAULT_ROLES.filter((role) => role.phase === 'brainstorm').length, 5);
  assert.equal(DEFAULT_ROLES.filter((role) => role.phase === 'code').length, 6);
  const names = new Set(DEFAULT_ROLES.map((role) => role.name));
  assert.equal(names.size, DEFAULT_ROLES.length);
  for (const role of DEFAULT_ROLES) {
    assert.ok(role.label.length > 0, `${role.name} needs a label`);
    assert.ok(role.executionPrompt.length > 0, `${role.name} needs an execution prompt`);
  }
});

test('published defaults pin no vendor route, so any profile can install it', () => {
  for (const role of DEFAULT_ROLES) {
    assert.equal(role.provider, '', `${role.name} must not ship a vendor provider`);
    assert.equal(role.model, '', `${role.name} must not ship a vendor model`);
  }
});

test('normalizeRoles keeps route-less roles and drops rows without a name', () => {
  const roles = normalizeRoles([
    { name: 'inherit', provider: '', model: '' },
    { name: '', provider: 'p', model: 'm' },
    null,
  ]);
  assert.deepEqual(
    roles.map((role) => role.name),
    ['inherit'],
  );
  assert.equal(roles[0].phase, 'code');
  assert.equal(roles[0].enabled, true);
  assert.equal(roleRouteText(roles[0]), '继承队长');
});

test('withFallbackRoute fills only roles that have no explicit route', () => {
  const filled = withFallbackRoute(
    [
      { name: 'auto', provider: '', model: '' },
      { name: 'pinned', provider: 'p', model: 'm', reasoningEffort: 'low' },
    ],
    { provider: 'fallback-p', model: 'fallback-m', reasoningEffort: 'high' },
  );
  assert.equal(filled[0].provider, 'fallback-p');
  assert.equal(filled[0].model, 'fallback-m');
  assert.equal(filled[0].reasoningEffort, 'high');
  assert.equal(filled[1].provider, 'p');
  assert.equal(filled[1].reasoningEffort, 'low');

  const untouched = withFallbackRoute([{ name: 'auto' }], { provider: 'p' });
  assert.equal(untouched[0].provider, '', 'a half-configured fallback must not fill');
});

test('rolesForPhase filters by phase and enablement', () => {
  const roles = [
    { name: 'a', provider: 'p', model: 'm', phase: 'brainstorm', enabled: true },
    { name: 'b', provider: 'p', model: 'm', phase: 'brainstorm', enabled: false },
    { name: 'c', provider: 'p', model: 'm', phase: 'code', enabled: true },
  ];
  assert.deepEqual(
    rolesForPhase(roles, 'brainstorm').map((role) => role.name),
    ['a'],
  );
  assert.deepEqual(
    rolesForPhase(roles, 'code').map((role) => role.name),
    ['c'],
  );
});

test('prompt section explains route-less inheritance and lists the table', () => {
  const text = buildPromptSection(DEFAULT_ROLES);
  assert.match(text, /pipeline_start/);
  assert.match(text, /pipeline_cancel/);
  assert.match(text, /brainstorm/);
  assert.match(text, /继承队长/);
  assert.match(rolesTableText(DEFAULT_ROLES), /\| scout \|/);
});
