import assert from 'node:assert/strict';
import { test } from 'node:test';
import { circuitById } from '../shared/circuits.ts';

const track = circuitById('zurich')!.build();

test('the Lake Zurich circuit builds and its layout is pinned', () => {
  const def = circuitById('zurich')!;
  assert.equal(def.number, 6);
  // Pinned like the others: changing the outline would make every stored run replay differently.
  assert.equal(track.n, 833);
  assert.equal(Math.round(track.length), 1667);
});

test('the grid is on the west shore, heading down the lake away from the city', () => {
  // North-up map with world x = -screen x: down the lake is south-east, so +z falls and x falls.
  assert.ok(track.tz[0] < -0.8, `tz ${track.tz[0]}`);
  assert.ok(track.tx[0] < -0.4, `tx ${track.tx[0]}`);
});
