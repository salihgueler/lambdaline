import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { DUOMO, buildDuomoModel } from '../client/src/game/landmarks.ts';

test('the Duomo model is life size', () => {
  const box = new THREE.Box3().setFromObject(buildDuomoModel(), true);
  const size = box.getSize(new THREE.Vector3());
  // Ground to the top of the Madonnina.
  assert.ok(Math.abs(box.max.y - DUOMO.height) < 0.5, `height ${box.max.y}`);
  assert.ok(Math.abs(box.min.y) < 0.01, `ground ${box.min.y}`);
  // Across the transept arms.
  assert.ok(Math.abs(size.x - DUOMO.transeptWidth) < 0.5, `width ${size.x}`);
  // From the nave behind the facade to the back of the apse.
  assert.ok(Math.abs(box.min.z + DUOMO.length) < 0.5, `length ${-box.min.z}`);
});
