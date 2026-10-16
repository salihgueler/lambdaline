import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SELF_GHOST, ghostColors } from '../client/src/game/palette.ts';

const hueOf = (c: number): number => {
  const r = ((c >> 16) & 255) / 255;
  const g = ((c >> 8) & 255) / 255;
  const b = (c & 255) / 255;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d === 0) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};

const ids = Array.from({ length: 11 }, (_, i) => `0d6f1d1c-6a1f-4a55-9a26-6e8c1d6b1a${10 + i}~driver${i}`);

test('every ghost in a race gets its own color, away from the player and boost colors', () => {
  const colors = ghostColors(ids.map((id) => ({ id })));
  const hues = colors.map(hueOf);
  for (let i = 0; i < hues.length; i++) {
    assert.ok(hues[i] >= 65, `hue ${hues[i].toFixed(0)} is too close to the player orange or boost yellow`);
    for (let j = 0; j < i; j++) {
      const gap = Math.min(Math.abs(hues[i] - hues[j]), 360 - Math.abs(hues[i] - hues[j]));
      assert.ok(gap >= 15, `ghosts ${i} and ${j} are ${gap.toFixed(0)} degrees apart`);
    }
  }
});

test('a driver keeps the same color, and your own ghost stays lavender', () => {
  assert.deepEqual(ghostColors([{ id: ids[3] }]), ghostColors([{ id: ids[3] }]));
  assert.equal(ghostColors([{ id: ids[0], self: true }])[0], SELF_GHOST);
  assert.equal(ghostColors([{ id: 'pacer' }])[0], ghostColors([{ id: 'pacer' }, { id: ids[1] }])[0]);
});
