import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_LIVERY, LIVERIES, cycleLivery, liveryById } from '../client/src/game/liveries.ts';
import { CAR_IDS } from '../shared/cars.ts';

test('the liveries have unique ids and the default is the original paint', () => {
  assert.equal(new Set(LIVERIES.map((l) => l.id)).size, LIVERIES.length);
  assert.deepEqual(
    LIVERIES.map((l) => l.id),
    ['lambdaline', 'kiro', 'aws', 'italia', 'codemotion', 'sverige', 'schweiz', 'vegas', 'nippon', 'brum'],
  );
  assert.equal(DEFAULT_LIVERY, 'lambdaline');
});

test('an unknown or missing saved livery falls back to the default', () => {
  assert.equal(liveryById('nope').id, DEFAULT_LIVERY);
  assert.equal(liveryById(null).id, DEFAULT_LIVERY);
  assert.equal(liveryById('italia').id, 'italia');
});

test('cycling wraps around in both directions', () => {
  assert.equal(cycleLivery('brum', 1).id, 'lambdaline');
  assert.equal(cycleLivery('lambdaline', -1).id, 'brum');
  assert.equal(cycleLivery('kiro', 1).id, 'aws');
});

test('the Italia car shows the flag from behind: green on the left, red on the right', () => {
  const italia = liveryById('italia');
  assert.equal(italia.pods[0], 0x009246);
  assert.equal(italia.pods[1], 0xce2b37);
});

test('every car the server accepts has a paint job', () => {
  assert.deepEqual(
    LIVERIES.map((l) => l.id),
    [...CAR_IDS],
  );
});

test('no two cars look alike from behind', () => {
  // The chase camera sees the pods, the wing and the trim. Each car needs its own mix.
  const look = LIVERIES.map((l) => [l.pods.join(), l.wing.join(), l.trim, l.decal].join('|'));
  assert.equal(new Set(look).size, LIVERIES.length);
  // The Codemotion car is blue on the left and orange on the right, not another orange car.
  const cm = liveryById('codemotion');
  assert.notEqual(cm.pods[0], cm.pods[1]);
});

test('the Italia wing is the flag, green to red from the car\'s left', () => {
  assert.deepEqual(liveryById('italia').wing, [0x009246, 0xf1f2f1, 0xce2b37]);
});
