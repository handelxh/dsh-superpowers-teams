import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createSkillProvider, DEFAULT_RANK } from '../lib/skills.js';

const skillDir = fileURLToPath(new URL('../skills/', import.meta.url));
const provider = createSkillProvider({
  skillDir,
  providerName: 'superpowers-teams',
  rank: DEFAULT_RANK,
});

test('the bundled skill provider lists every bundled superpowers skill', async () => {
  const listing = await provider.list({});
  assert.equal(listing.complete, true);
  assert.equal(listing.candidates.length, 16);
  const names = listing.candidates.map((candidate) => candidate.name).sort();
  assert.ok(names.includes('superpower-brainstorming'));
  assert.ok(names.includes('superpower-writing-plans'));
  assert.ok(names.includes('superpower-subagent-driven-development'));
  assert.ok(names.includes('superpower-team-start'));
  for (const candidate of listing.candidates) {
    assert.match(candidate.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.equal(candidate.rank, DEFAULT_RANK);
    assert.equal(candidate.provider, 'superpowers-teams');
    assert.equal(candidate.source, 'bundled');
  }
});

test('loading a skill returns its body and resource base', async () => {
  const listing = await provider.list({});
  const candidate = listing.candidates.find((entry) => entry.name === 'superpower-brainstorming');
  assert.ok(candidate);
  const definition = await provider.get(candidate, {});
  assert.ok(definition.content.includes('Brainstorming'));
  assert.equal(definition.name, 'superpower-brainstorming');
  assert.ok(definition.description.length > 20);
  assert.equal(definition.resourceBase.kind, 'directory');
});

test('an unreadable directory yields an incomplete empty listing instead of throwing', async () => {
  const broken = createSkillProvider({
    skillDir: 'Z:/definitely-not-a-real-directory',
    providerName: 'broken',
  });
  const listing = await broken.list({});
  assert.equal(listing.complete, false);
  assert.deepEqual(listing.candidates, []);
});
