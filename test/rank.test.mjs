import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_RANK } from '../lib/skills.js';

test('bundled skills defer to the installed superpowers package', () => {
  // Lower rank wins. The installed @jasonfreelab/dsh-superpowers registers at
  // 550; our 560 must lose to it so we never overwrite the user's copy.
  assert.equal(DEFAULT_RANK, 560);
  assert.ok(DEFAULT_RANK > 550, 'rank must be greater than the upstream 550');
});
