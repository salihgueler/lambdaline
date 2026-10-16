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

// A full board: 10 other ghosts plus your own best.
const board = [{ self: true }, ...Array.from({ length: 10 }, () => ({ self: false }))];

test('every ghost gets its own color, away from orange, yellow and purple', () => {
  for (let run = 0; run < 200; run++) {
    const colors = ghostColors(board);
    assert.equal(colors[0], SELF_GHOST);
    const hues = colors.slice(1).map(hueOf);
    for (let i = 0; i < hues.length; i++) {
      assert.ok(hues[i] >= 65 && hues[i] <= 352, `hue ${hues[i].toFixed(0)} is too close to orange or yellow`);
      assert.ok(hues[i] <= 240 || hues[i] >= 315, `hue ${hues[i].toFixed(0)} looks like your own lavender ghost`);
      for (let j = 0; j < i; j++) {
        const gap = Math.min(Math.abs(hues[i] - hues[j]), 360 - Math.abs(hues[i] - hues[j]));
        assert.ok(gap >= 14, `ghosts ${i} and ${j} are only ${gap.toFixed(0)} degrees apart`);
      }
    }
  }
});

test('colors are picked fresh each time', () => {
  const two = [{ self: false }, { self: false }];
  const a = ghostColors(two, () => 0.1);
  const b = ghostColors(two, () => 0.7);
  assert.notDeepEqual(a, b);
});
