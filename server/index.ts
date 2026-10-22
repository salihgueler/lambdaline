/**
 * LambdaLine server entry point.
 *
 * Locally:   AWS_LAMBDA_HTTP_ENDPOINT=127.0.0.1:8787 node dist/index.js
 * On Lambda: the runtime sets AWS_LAMBDA_HTTP_ENDPOINT and routes HTTPS traffic to it.
 */
import { serve } from '@hono/node-server';
import { join } from 'node:path';
import { createApp } from './app.ts';
import { builderIdChecker } from './builder-id.ts';
import { MemoryStore, type RunStore } from './store.ts';
import { mountStatic } from './static.ts';

const region = process.env.AWS_REGION ?? 'local';
const version = process.env.LAMBDALINE_VERSION ?? 'dev';

async function makeStore(): Promise<RunStore> {
  const table = process.env.TABLE_NAME;
  if (!table) return new MemoryStore();
  // Loaded only when a table is configured so local runs never touch the SDK.
  const { DynamoStore } = await import('./dynamo-store.ts');
  return new DynamoStore(table, region === 'local' ? 'eu-west-1' : region);
}

const store = await makeStore();
// Driver tags must be builder.aws.com aliases. REQUIRE_BUILDER_ID=0 turns that off,
// for example to race offline.
const builderIds = process.env.REQUIRE_BUILDER_ID === '0' ? undefined : builderIdChecker();
const { app } = createApp({ store, region, version, builderIds, dailyTimeZone: process.env.DAILY_TIME_ZONE || undefined });
const files = await mountStatic(app, process.env.LAMBDALINE_STATIC_DIR ?? join(import.meta.dirname, 'client'));

// Bind exactly what Lambda gives us. The fallback is loopback for local runs.
const [host, port] = (process.env.AWS_LAMBDA_HTTP_ENDPOINT ?? '127.0.0.1:8787').split(':');
const server = serve({ fetch: app.fetch, hostname: host, port: Number(port) }, () => {
  console.log(JSON.stringify({ msg: 'listening', host, port: Number(port), region, version, store: store.kind, staticFiles: files }));
});

process.on('SIGTERM', () => {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 800).unref();
});
