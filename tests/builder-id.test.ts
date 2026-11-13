import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodeInputs } from '../shared/codec.ts';
import { pacerInputs } from '../shared/pacer.ts';
import { circuitById } from '../shared/circuits.ts';
import { normalizeBuilderId } from '../shared/entry.ts';
import { createApp } from '../server/app.ts';
import { builderIdChecker, type BuilderIdChecker, type BuilderIdStatus } from '../server/builder-id.ts';
import { MemoryStore } from '../server/store.ts';

const ID = '0d6f1d1c-6a1f-4a55-9a26-6e8c1d6b1a11';
const track = circuitById('pankow')!.build();
const inputs = encodeInputs(pacerInputs(track, 1.1));

/** Answers from a fixed table and counts the lookups it was asked for. */
function fakeChecker(table: Record<string, BuilderIdStatus>): BuilderIdChecker & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    async check(alias) {
      asked.push(alias);
      return table[alias] ?? 'invalid';
    },
  };
}

function setup(builderIds?: BuilderIdChecker) {
  return createApp({ store: new MemoryStore(), region: 'test-1', version: 'test', liveIntervalMs: 50, builderIds }).app;
}

async function postJson(app: ReturnType<typeof setup>, path: string, body: unknown) {
  const res = await app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

test('aliases are lower-cased, lose a leading @, and must be letters and digits', () => {
  assert.equal(normalizeBuilderId(' @SalihGueler '), 'salihgueler');
  assert.equal(normalizeBuilderId('salih.g'), null);
  assert.equal(normalizeBuilderId('s'), null);
  assert.equal(normalizeBuilderId('a'.repeat(40)), 'a'.repeat(40), 'no length cap: builder.aws.com decides');
});

test('the checker maps 200 and 404 and caches the answer', async () => {
  const calls: string[] = [];
  const checker = builderIdChecker(async (alias) => {
    calls.push(alias);
    return alias === 'salihgueler' ? 200 : 404;
  });
  assert.equal(await checker.check('SalihGueler'), 'valid');
  assert.equal(await checker.check('salihgueler'), 'valid');
  assert.equal(await checker.check('nobodyhere'), 'invalid');
  assert.deepEqual(calls, ['salihgueler', 'nobodyhere'], 'one lookup per alias');
  assert.equal(await checker.check('not valid!'), 'invalid');
  assert.equal(calls.length, 2, 'a malformed alias never reaches builder.aws.com');
});

test('concurrent checks of one alias share a lookup', async () => {
  let calls = 0;
  let release: (code: number) => void = () => {};
  const gate = new Promise<number>((r) => (release = r));
  const checker = builderIdChecker(async () => {
    calls++;
    return gate;
  });
  const pending = [checker.check('salihgueler'), checker.check('salihgueler'), checker.check('salihgueler')];
  release(200);
  assert.deepEqual(await Promise.all(pending), ['valid', 'valid', 'valid']);
  assert.equal(calls, 1);
});

test('an unreachable builder.aws.com is unknown and is not cached', async () => {
  let calls = 0;
  const checker = builderIdChecker(async () => {
    calls++;
    throw new Error('offline');
  });
  assert.equal(await checker.check('salihgueler'), 'unknown');
  assert.equal(await checker.check('salihgueler'), 'unknown');
  assert.equal(calls, 2);
});

test('the circuit list says whether Builder IDs are required', async () => {
  const on = (await (await setup(fakeChecker({})).request('/api/circuits')).json()) as { builderIds: boolean };
  const off = (await (await setup().request('/api/circuits')).json()) as { builderIds: boolean };
  assert.equal(on.builderIds, true);
  assert.equal(off.builderIds, false);
});

test('/api/builder-id reports the alias status', async () => {
  const app = setup(fakeChecker({ salihgueler: 'valid' }));
  assert.deepEqual((await postJson(app, '/api/builder-id', { alias: '@SalihGueler' })).json, { enabled: true, status: 'valid', alias: 'salihgueler' });
  assert.equal((await postJson(app, '/api/builder-id', { alias: 'nobodyhere' })).json.status, 'invalid');
  assert.equal((await postJson(app, '/api/builder-id', { alias: 'bad alias' })).json.status, 'invalid');
  assert.equal((await postJson(setup(), '/api/builder-id', { alias: 'Anyone' })).json.enabled, false);
});

test('runs are only accepted under a Builder ID, stored in lower case', async () => {
  const checker = fakeChecker({ salihgueler: 'valid', offline: 'unknown' });
  const app = setup(checker);
  const run = (name: string) => postJson(app, '/api/runs', { circuit: 'pankow', playerId: ID, name, inputs });

  const bad = await run('Nobody Here');
  assert.equal(bad.status, 400);
  const missing = await run('nobodyhere');
  assert.equal(missing.status, 400);
  assert.match(String(missing.json.error), /not an alias/);

  const ok = await run('SalihGueler');
  assert.equal(ok.status, 200);
  assert.equal(ok.json.verified, true);
  const board = (await (await app.request('/api/leaderboard?circuit=pankow')).json()) as { entries: Array<{ name: string }> };
  assert.ok(board.entries.some((e) => e.name === 'salihgueler'));

  // builder.aws.com down: the run still counts.
  assert.equal((await run('offline')).status, 200);
});

test('one address gets 20 alias lookups a minute', async () => {
  const app = setup(fakeChecker({ salihgueler: 'valid' }));
  const ask = (ip: string) =>
    app.request('/api/builder-id', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip }, body: JSON.stringify({ alias: 'salihgueler' }) });
  for (let i = 0; i < 20; i++) assert.equal((await ask('203.0.113.7')).status, 200);
  assert.equal((await ask('203.0.113.7')).status, 429);
  assert.equal((await ask('198.51.100.2')).status, 200, 'other addresses are not affected');
});
