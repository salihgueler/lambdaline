import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_LIVERY, LIVERIES, cycleLivery, liveryById } from '../client/src/game/liveries.ts';

test('the liveries have unique ids and the default is the original paint', () => {
  assert.equal(new Set(LIVERIES.map((l) => l.id)).size, LIVERIES.length);
  assert.deepEqual(
    LIVERIES.map((l) => l.id),
    ['lambdaline', 'kiro', 'aws', 'italia', 'codemotion'],
  );
  assert.equal(DEFAULT_LIVERY, 'lambdaline');
});

test('an unknown or missing saved livery falls back to the default', () => {
  assert.equal(liveryById('nope').id, DEFAULT_LIVERY);
  assert.equal(liveryById(null).id, DEFAULT_LIVERY);
  assert.equal(liveryById('italia').id, 'italia');
});

test('cycling wraps around in both directions', () => {
  assert.equal(cycleLivery('codemotion', 1).id, 'lambdaline');
  assert.equal(cycleLivery('lambdaline', -1).id, 'codemotion');
  assert.equal(cycleLivery('kiro', 1).id, 'aws');
});

test('the Italia car shows the flag from behind: green on the left, red on the right', () => {
  const italia = liveryById('italia');
  assert.equal(italia.pods[0], 0x009246);
  assert.equal(italia.pods[1], 0xce2b37);
});
