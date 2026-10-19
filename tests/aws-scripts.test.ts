import assert from 'node:assert/strict';
import { test } from 'node:test';
import { globalMove, isNotFound, list, nextWeights, orNull } from '../scripts/aws/config.ts';

const named = (name: string): Error => Object.assign(new Error(name), { name });

test('list splits Regions on spaces and commas', () => {
  assert.deepEqual(list('us-east-1 ap-northeast-1'), ['us-east-1', 'ap-northeast-1']);
  assert.deepEqual(list(' us-east-1,ap-northeast-1 , eu-west-1 '), ['us-east-1', 'ap-northeast-1', 'eu-west-1']);
  assert.deepEqual(list(''), []);
});

test('globalMove reads CANARY and PROMOTE', () => {
  assert.deepEqual(globalMove(undefined, undefined), { kind: 'stay' });
  assert.deepEqual(globalMove('', ''), { kind: 'stay' });
  assert.deepEqual(globalMove(undefined, '1'), { kind: 'promote' });
  assert.deepEqual(globalMove('10', undefined), { kind: 'canary', percent: 10 });
});

test('globalMove refuses values it cannot act on', () => {
  assert.throws(() => globalMove('10', '1'), /not both/);
  assert.throws(() => globalMove(undefined, 'yes'), /PROMOTE must be 1/);
  for (const bad of ['0', '100', '12.5', 'ten', '-5']) assert.throws(() => globalMove(bad, undefined), /CANARY/);
});

test('nextWeights promotes to the new revision alone', () => {
  assert.deepEqual(nextWeights([{ revisionId: 'rev-a', weight: 100 }], 'rev-b', { kind: 'promote' }), [{ revisionId: 'rev-b', weight: 100 }]);
});

test('nextWeights splits a canary with the revision serving the most traffic', () => {
  const current = [
    { revisionId: 'rev-a', weight: 20 },
    { revisionId: 'rev-b', weight: 80 },
  ];
  assert.deepEqual(nextWeights(current, 'rev-c', { kind: 'canary', percent: 10 }), [
    { revisionId: 'rev-b', weight: 90 },
    { revisionId: 'rev-c', weight: 10 },
  ]);
});

test('nextWeights refuses a canary with nothing to split against', () => {
  assert.throws(() => nextWeights([], 'rev-a', { kind: 'canary', percent: 10 }), /no other revision/);
  assert.throws(() => nextWeights([{ revisionId: 'rev-a', weight: 100 }], 'rev-a', { kind: 'canary', percent: 10 }), /no other revision/);
});

test('isNotFound covers each service and nothing else', () => {
  for (const name of ['ResourceNotFoundException', 'NoSuchEntityException', 'NotFound', 'NoSuchBucket']) assert.ok(isNotFound(named(name)), name);
  for (const name of ['AccessDeniedException', 'ValidationException', 'Error']) assert.ok(!isNotFound(named(name)), name);
  assert.ok(!isNotFound('ResourceNotFoundException'));
});

test('orNull returns null for a missing resource and rethrows anything else', async () => {
  assert.equal(await orNull(() => Promise.resolve(42)), 42);
  assert.equal(await orNull(() => Promise.reject(named('ResourceNotFoundException'))), null);
  await assert.rejects(orNull(() => Promise.reject(named('AccessDeniedException'))), /AccessDeniedException/);
});
