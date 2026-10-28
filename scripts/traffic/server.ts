/**
 * Presenter page for showing a lot of traffic arriving at LambdaLine.
 *
 *   npm run traffic                      # the re:Invent copy's global endpoint
 *   npm run traffic -- https://<domain>  # another copy
 *
 * Opens http://127.0.0.1:4646 (TRAFFIC_PORT changes the port). The page and its
 * controls are reachable from this machine only. The traffic itself comes from
 * this process, not from the browser, because a browser holds only a handful of
 * streams per site.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DEFAULT_CIRCUIT, circuitById } from '../../shared/circuits.ts';
import { PROTECTED } from '../aws/config.ts';
import { Engine, LIMITS } from './engine.ts';

/** The copy made for the session (lambdaline-reinvent), global endpoint. */
const SESSION_COPY = 'https://2927q7t79zjqsbty.lambda-web.global.on.aws';

const HOST = '127.0.0.1';
const port = Number(process.env.TRAFFIC_PORT ?? 4646);
const target = new URL(process.argv[2] ?? process.env.TRAFFIC_TARGET ?? SESSION_COPY);
const circuit = process.env.TRAFFIC_CIRCUIT ?? 'duomo';
// How many new viewers a second when the target goes up. A real crowd arrives over seconds, not at once.
const ramp = Number(process.env.TRAFFIC_RAMP ?? 200);

if (target.protocol !== 'https:' && target.hostname !== '127.0.0.1') throw new Error('target must be https, or a local server on 127.0.0.1');
if (PROTECTED.domains.includes(target.hostname)) {
  console.error(`refusing to send traffic to ${target.hostname}: it serves the live game. Use the session copy.`);
  process.exit(1);
}
if (!circuitById(circuit)) throw new Error(`unknown circuit ${circuit}; default is ${DEFAULT_CIRCUIT}`);
if (!Number.isFinite(ramp) || ramp < 1 || ramp > 1000) throw new Error('TRAFFIC_RAMP must be 1-1000 viewers a second');

// The page names the target without printing its address, so it can be on screen.
const label = target.origin === SESSION_COPY ? 'lambdaline-reinvent, global endpoint' : target.hostname.endsWith('.on.aws') ? 'web function endpoint' : target.host;

const engine = new Engine(target, circuit, ramp);
engine.start();
const page = await readFile(join(import.meta.dirname, 'page.html'), 'utf8');
const fontDir = join(import.meta.dirname, '..', '..', 'node_modules', '@fontsource', 'ibm-plex-mono', 'files');
const FONTS = new Map<string, Buffer>();
for (const weight of [400, 500, 700]) {
  const name = `ibm-plex-mono-latin-${weight}-normal.woff2`;
  FONTS.set(`/fonts/${name}`, await readFile(join(fontDir, name)));
}
const allowedHosts = new Set([`${HOST}:${port}`, `localhost:${port}`]);
const allowedOrigins = new Set([...allowedHosts].map((h) => `http://${h}`));

function send(res: ServerResponse, status: number, type: string, body: string): void {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(body);
}

async function readBody(req: IncomingMessage): Promise<string> {
  let body = '';
  for await (const chunk of req) {
    body += String(chunk);
    if (body.length > 1024) throw new Error('body too large');
  }
  return body;
}

const server = createServer(async (req, res) => {
  // Only this machine's browser, by its own address. A page on another site
  // cannot drive the controls (Origin check) or read them through DNS tricks (Host check).
  if (!allowedHosts.has(req.headers.host ?? '')) return send(res, 403, 'text/plain', 'forbidden');
  const path = new URL(req.url ?? '/', `http://${HOST}`).pathname;

  if (req.method === 'GET' && path === '/') {
    res.setHeader(
      'content-security-policy',
      "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'",
    );
    return send(res, 200, 'text/html; charset=utf-8', page);
  }

  // The game's own font, from its dev dependency. Only these three files.
  const font = FONTS.get(path);
  if (req.method === 'GET' && font) {
    res.writeHead(200, { 'content-type': 'font/woff2', 'cache-control': 'max-age=86400' });
    return res.end(font);
  }

  if (req.method === 'GET' && path === '/events') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
    const push = (): void => {
      res.write(`data: ${JSON.stringify({ ...engine.snapshot(), label, circuit, limits: LIMITS })}\n\n`);
    };
    push();
    const timer = setInterval(push, 1000);
    req.on('close', () => clearInterval(timer));
    return;
  }

  if (req.method === 'POST' && path === '/control') {
    if (!allowedOrigins.has(req.headers.origin ?? '')) return send(res, 403, 'text/plain', 'forbidden');
    if (!(req.headers['content-type'] ?? '').startsWith('application/json')) return send(res, 415, 'text/plain', 'json only');
    let cmd: { viewers?: unknown; runsPerSecond?: unknown; drop?: unknown };
    try {
      cmd = JSON.parse(await readBody(req)) as typeof cmd;
    } catch {
      return send(res, 400, 'text/plain', 'bad json');
    }
    const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
    engine.set({ viewers: num(cmd.viewers), runsPerSecond: num(cmd.runsPerSecond) });
    const drop = num(cmd.drop);
    const dropped = drop !== undefined ? engine.drop(drop) : 0;
    return send(res, 200, 'application/json', JSON.stringify({ ok: true, dropped }));
  }

  send(res, 404, 'text/plain', 'not found');
});

server.listen(port, HOST, () => {
  console.log(`traffic page: http://${HOST}:${port}  (target: ${label}, circuit: ${circuit})`);
});

const shutdown = (): void => {
  engine.stop();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
