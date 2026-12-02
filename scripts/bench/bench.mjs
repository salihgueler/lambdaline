#!/usr/bin/env node
// Runs the SVS327 benchmarks, writes an HTML report and opens it.
//
//   npm run benchmark                       # full run: rehearsal (~10 min), queries, package size
//   npm run benchmark -- --from scripts/bench/rehearsal-2026-11-25.jsonl
//                                           # skip the rehearsal, report on saved snapshots
//   npm run benchmark -- --no-package --no-open
//
// Needs Node 24, the AWS CLI and npm install done in this repo. Reports go to bench-results/.
// AWS_PROFILE picks the account (default: "default"). Region is eu-west-1.
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const REGION = 'eu-west-1';
const SESSION_GROUP = '/aws/lambda/web/lambdaline-reinvent';
const LIVE_GROUP = '/aws/lambda/web/lambdaline';
const TRAFFIC = 'http://127.0.0.1:4646';
const STAGES = [
  { viewers: 100, runsPerSecond: 5, seconds: 120 },
  { viewers: 500, runsPerSecond: 10, seconds: 180 },
  { viewers: 1000, runsPerSecond: 10, seconds: 240 },
];

// ---- arguments -------------------------------------------------------------------------
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const repo = ROOT;
// npm runs scripts from the repo root, but INIT_CWD keeps a relative --from path working from anywhere.
const from = option('--from')
  ? resolve(process.env.INIT_CWD ?? process.cwd(), option('--from').replace(/^~(?=\/|$)/, homedir()))
  : undefined;
const profile = process.env.AWS_PROFILE ?? 'default';
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const outDir = join(ROOT, 'bench-results', `results-${stamp}`);
mkdirSync(outDir, { recursive: true });

const log = (msg) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${msg}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- slide 11: rehearsal ---------------------------------------------------------------
async function control(body) {
  const res = await fetch(`${TRAFFIC}/control`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: TRAFFIC },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`traffic page control returned ${res.status}`);
}

function startTraffic() {
  return new Promise((ok, fail) => {
    const child = spawn(process.execPath, ['--import', 'tsx', 'scripts/traffic/server.ts'], {
      cwd: repo,
      env: { ...process.env, TRAFFIC_RAMP: '20' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const timer = setTimeout(() => fail(new Error('traffic page did not start in 30 s')), 30_000);
    child.stdout.on('data', (d) => {
      if (String(d).includes('traffic page:')) {
        clearTimeout(timer);
        ok(child);
      }
    });
    child.stderr.on('data', (d) => process.stderr.write(d));
    child.on('exit', (code) => {
      clearTimeout(timer);
      fail(new Error(`traffic page exited with code ${code}`));
    });
  });
}

async function rehearsal() {
  const file = join(outDir, 'rehearsal.jsonl');
  writeFileSync(file, '');
  const busy = await fetch(TRAFFIC).then(() => true, () => false);
  if (busy) throw new Error(`a traffic page is already running on ${TRAFFIC}; stop it (Ctrl+C in its terminal) and run again`);
  log('starting the traffic page');
  const traffic = await startTraffic();
  let latest = null;
  const events = await fetch(`${TRAFFIC}/events`);
  (async () => {
    const decoder = new TextDecoder();
    let buf = '';
    for await (const chunk of events.body) {
      buf += decoder.decode(chunk, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (line.startsWith('data: ')) latest = JSON.parse(line.slice(6));
      }
    }
  })().catch(() => {});

  const start = new Date();
  try {
    for (const stage of STAGES) {
      await control({ viewers: stage.viewers, runsPerSecond: stage.runsPerSecond });
      log(`${stage.viewers} viewers, ${stage.runsPerSecond} laps a second for ${stage.seconds / 60} min`);
      for (let t = 0; t < stage.seconds; t += 10) {
        await sleep(10_000);
        appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), stage: stage.viewers, snap: latest })}\n`);
      }
    }
    await control({ viewers: 0, runsPerSecond: 0 });
  } finally {
    traffic.removeAllListeners('exit');
    traffic.kill('SIGTERM');
  }
  log('rehearsal done, traffic page stopped');
  return { file, start, end: new Date() };
}

function readSnapshots(file) {
  return readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
    .filter((r) => r.snap);
}

// ---- slides 12 and 13: Logs Insights ---------------------------------------------------
const QUERIES = {
  cold: 'filter type="platform.initReport" | stats count() as inits, pct(record.metrics.totalDurationMs,50) as p50, pct(record.metrics.totalDurationMs,90) as p90, max(record.metrics.totalDurationMs) as worst by region',
  cpu: 'filter type="platform.invokeReport" | stats count() as envs, sum(record.metrics.totalCpuTimeMs) as cpu, sum(record.metrics.totalDurationMs) as up, sum(record.metrics.totalRequests) as reqs, sum(record.metrics.maxMemoryUsageMb * record.metrics.totalDurationMs) as mbms, max(record.metrics.maxMemoryUsageMb) as maxmb',
};

// Web Functions rates (Arm only). Defaults are the US East (N. Virginia) rates used in the
// examples on https://aws.amazon.com/lambda/pricing/. The copies run in eu-west-1, where rates
// may differ: set PRICE_VCPU_SECOND, PRICE_GB_SECOND and PRICE_PER_MILLION_REQUESTS to override.
const PRICES = {
  vcpuSecond: Number(process.env.PRICE_VCPU_SECOND ?? 0.0000276944),
  gbSecond: Number(process.env.PRICE_GB_SECOND ?? 0.0000036667),
  perMillionRequests: Number(process.env.PRICE_PER_MILLION_REQUESTS ?? 0.3),
  source: process.env.PRICE_VCPU_SECOND || process.env.PRICE_GB_SECOND || process.env.PRICE_PER_MILLION_REQUESTS
    ? 'rates from PRICE_* environment variables'
    : 'US East (N. Virginia) Arm rates from the Lambda pricing page examples',
};

// Cost from one invokeReport row. Memory uses each environment's peak memory for its whole
// uptime, so it is an upper bound on consumed memory. Free tier and data transfer are left out.
function cost(row) {
  if (!row || Number(row.envs) === 0) return null;
  const vcpuSeconds = Number(row.cpu) / 1000;
  const gbSeconds = Number(row.mbms) / 1024 / 1000;
  const requests = Number(row.reqs);
  const parts = {
    vcpu: vcpuSeconds * PRICES.vcpuSecond,
    memory: gbSeconds * PRICES.gbSecond,
    requests: (requests / 1_000_000) * PRICES.perMillionRequests,
  };
  return { vcpuSeconds, gbSeconds, requestCount: requests, ...parts, total: parts.vcpu + parts.memory + parts.requests };
}

async function aws(...rest) {
  const { stdout } = await run('aws', [...rest, '--region', REGION, '--profile', profile, '--output', 'json']);
  return JSON.parse(stdout);
}

async function insights(kind, group, start, end) {
  const { queryId } = await aws('logs', 'start-query', '--log-group-name', group,
    '--start-time', String(Math.floor(start.getTime() / 1000)), '--end-time', String(Math.ceil(end.getTime() / 1000)),
    '--query-string', QUERIES[kind]);
  for (;;) {
    await sleep(2000);
    const r = await aws('logs', 'get-query-results', '--query-id', queryId);
    if (r.status === 'Running' || r.status === 'Scheduled') continue;
    if (r.status !== 'Complete') throw new Error(`${kind} query on ${group}: ${r.status}`);
    return r.results.map((row) => Object.fromEntries(row.map((f) => [f.field, f.value])));
  }
}

async function packageSize() {
  log('building dist/function.zip');
  await run('npm', ['run', 'package'], { cwd: repo, maxBuffer: 20 * 1024 * 1024 });
  const { stdout } = await run('git', ['rev-parse', '--short', 'HEAD'], { cwd: repo });
  return { bytes: statSync(join(repo, 'dist', 'function.zip')).size, commit: stdout.trim() };
}

// ---- report ----------------------------------------------------------------------------
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const num = (v) => Number(v).toLocaleString('en-US');
const range = (xs) => {
  const ys = xs.filter((x) => Number.isFinite(x));
  if (ys.length === 0) return 'n/a';
  const lo = Math.min(...ys);
  const hi = Math.max(...ys);
  return lo === hi ? `${lo}` : `${lo}-${hi}`;
};

function stageSummary(rows) {
  return STAGES.map(({ viewers }) => {
    const stage = rows.filter((r) => r.stage === viewers);
    const settled = stage.filter((r) => r.snap.viewers.open >= viewers * 0.98);
    const last = settled.at(-1) ?? stage.at(-1);
    if (!last) return { viewers, missing: true };
    const envs = last.snap.environments;
    return {
      viewers,
      environments: envs.length,
      busiest: Math.max(...envs.map((e) => e.streams)),
      average: Math.round(last.snap.viewers.open / envs.length),
      split: envs.map((e) => e.streams).sort((a, b) => b - a),
      throttled: Math.max(...stage.map((r) => r.snap.runs.throttled)),
      rejected: Math.max(...stage.map((r) => r.snap.runs.rejected)),
      errors: Math.max(...stage.map((r) => r.snap.runs.errors)),
      failuresPerMinute: Math.max(...stage.map((r) => r.snap.viewers.failuresPerMinute)),
      postP50: range(settled.map((r) => Math.round(r.snap.runs.p50))),
      replayP50: range(settled.map((r) => r.snap.runs.replayP50)),
    };
  });
}

function chart(rows) {
  const W = 880, H = 260, L = 50, R = 50, T = 20, B = 30;
  const t0 = Date.parse(rows[0].at);
  const span = Math.max(1, Date.parse(rows.at(-1).at) - t0);
  const x = (r) => L + ((Date.parse(r.at) - t0) / span) * (W - L - R);
  const maxV = Math.max(...rows.map((r) => r.snap.viewers.open), 1);
  const maxE = Math.max(...rows.map((r) => r.snap.environments.length), 1);
  const yV = (v) => H - B - (v / maxV) * (H - T - B);
  const yE = (v) => H - B - (v / maxE) * (H - T - B);
  const line = (fn) => rows.map((r, i) => `${i ? 'L' : 'M'}${x(r).toFixed(1)},${fn(r).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Viewers and environments over time">
  <line x1="${L}" y1="${H - B}" x2="${W - R}" y2="${H - B}" class="axis"/>
  <path d="${line((r) => yV(r.snap.viewers.open))}" class="viewers"/>
  <path d="${line((r) => yE(r.snap.environments.length))}" class="envs"/>
  <text x="${L - 8}" y="${T + 4}" text-anchor="end" class="viewers-t">${num(maxV)}</text>
  <text x="${W - R + 8}" y="${T + 4}" class="envs-t">${maxE}</text>
  <text x="${L - 8}" y="${H - B}" text-anchor="end">0</text>
  <text x="${L}" y="${H - 8}">${esc(rows[0].at.slice(11, 19))} UTC</text>
  <text x="${W - R}" y="${H - 8}" text-anchor="end">${esc(rows.at(-1).at.slice(11, 19))} UTC</text>
</svg>
<p class="legend"><span class="viewers-t">&#9632; viewers connected (left axis)</span> <span class="envs-t">&#9632; execution environments (right axis)</span></p>`;
}

const usd = (v) => (v < 1 ? `$${v.toFixed(4)}` : `$${v.toFixed(2)}`);

function report({ rows, window, sessionCold, liveCold, liveCpu, sessionCpu, pkg, liveWindow, errors }) {
  const stages = stageSummary(rows);
  const withEnvs = (r) => {
    const c = cost(r?.[0]);
    return c ? { ...c, envs: r[0].envs } : null;
  };
  const sessionCost = withEnvs(sessionCpu);
  const liveCost = withEnvs(liveCpu);
  const cold = sessionCold?.[0];
  const cpu = liveCpu?.[0];
  const share = cpu ? ((Number(cpu.cpu) / Number(cpu.up)) * 100).toFixed(2) : null;
  const lcold = liveCold?.[0];
  const stageRows = stages.map((s) => s.missing ? `<tr><td>${num(s.viewers)}</td><td colspan="9">no snapshots</td></tr>` : `<tr>
    <td>${num(s.viewers)}</td><td>${s.environments}</td><td>${s.busiest}</td><td>${s.average}</td>
    <td>${s.throttled}</td><td>${s.rejected}</td><td>${s.errors}</td><td>${s.failuresPerMinute}</td>
    <td>${esc(s.postP50)} ms</td><td>${esc(s.replayP50)} ms</td></tr>`).join('');
  const splitRows = stages.filter((s) => !s.missing).map((s) => `<li><b>${num(s.viewers)} viewers:</b> ${s.split.join(', ')}</li>`).join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>SVS327 benchmarks ${esc(window.start.slice(0, 10))}</title>
<style>
  :root { --bg:#0b0d10; --panel:#14181d; --text:#e8eaed; --dim:#8b949e; --cyan:#3fd0e0; --orange:#ff9a3c; --line:#2a3038; }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--bg); color:var(--text); font:15px/1.5 "IBM Plex Mono", ui-monospace, Menlo, monospace; }
  main { max-width:960px; margin:0 auto; padding:40px 24px 64px; }
  h1 { font-size:26px; margin:0 0 4px; } h2 { font-size:17px; margin:0 0 14px; color:var(--cyan); text-transform:uppercase; letter-spacing:.08em; }
  .sub { color:var(--dim); margin:0 0 28px; }
  section { background:var(--panel); border:1px solid var(--line); border-radius:6px; padding:20px 22px; margin:0 0 20px; }
  .stats { display:grid; grid-template-columns:repeat(auto-fit,minmax(200px,1fr)); gap:14px; margin-bottom:16px; }
  .stat b { display:block; font-size:30px; color:var(--orange); } .stat span { color:var(--dim); font-size:13px; }
  table { width:100%; border-collapse:collapse; font-size:13px; } th,td { text-align:right; padding:6px 8px; border-bottom:1px solid var(--line); }
  th:first-child,td:first-child { text-align:left; } th { color:var(--dim); font-weight:500; }
  svg { width:100%; height:auto; } svg text { fill:var(--dim); font-size:11px; font-family:inherit; }
  .axis { stroke:var(--line); } .viewers { fill:none; stroke:var(--cyan); stroke-width:2; } .envs { fill:none; stroke:var(--orange); stroke-width:2; }
  .viewers-t { color:var(--cyan); fill:var(--cyan) !important; } .envs-t { color:var(--orange); fill:var(--orange) !important; }
  .legend { font-size:12px; display:flex; gap:24px; margin:6px 0 0; }
  code { background:#0b0d10; border:1px solid var(--line); border-radius:4px; padding:1px 5px; font-size:12px; }
  .note { color:var(--dim); font-size:13px; margin:12px 0 0; } .err { color:var(--orange); }
  ul { margin:8px 0 0; padding-left:20px; font-size:13px; }
</style></head><body><main>
<h1>SVS327 benchmarks</h1>
<p class="sub">Build interactive web apps with AWS Lambda &middot; lambdaline-reinvent, ${REGION} &middot; rehearsal ${esc(window.start.replace('T', ' ').slice(0, 19))} to ${esc(window.end.slice(11, 19))} UTC</p>
${errors.length ? `<section><h2>Problems</h2><ul>${errors.map((e) => `<li class="err">${esc(e)}</li>`).join('')}</ul></section>` : ''}
<section><h2>Slide 11 &middot; Many viewers, few environments</h2>
  <div class="stats">${stages.filter((s) => !s.missing).map((s) => `<div class="stat"><b>${s.environments}</b><span>environments for ${num(s.viewers)} viewers, busiest ${s.busiest}</span></div>`).join('')}</div>
  ${chart(rows)}
  <table><thead><tr><th>Viewers</th><th>Envs</th><th>Busiest</th><th>Average</th><th>429</th><th>Rejected</th><th>Errors</th><th>Failed reconnects/min</th><th>Lap post p50</th><th>Replay p50</th></tr></thead><tbody>${stageRows}</tbody></table>
  <p class="note">Streams per environment once settled:</p><ul>${splitRows}</ul>
  <p class="note">One laptop, 20 new viewers a second. Stages: 100 viewers at 5 laps/s for 2 min, 500 at 10 laps/s for 3 min, 1,000 at 10 laps/s for 4 min. Snapshot every 10 s. Counts of 429s, rejections and errors are the highest per-window value seen in the stage.</p>
</section>
<section><h2>Slide 12 &middot; No adapter, small cold start</h2>
  <div class="stats">
    <div class="stat"><b>${cold ? `${esc(cold.p50)} ms` : 'n/a'}</b><span>median cold start${cold ? `, ${esc(cold.inits)} inits` : ''}</span></div>
    <div class="stat"><b>${cold ? `${esc(cold.p90)} ms` : 'n/a'}</b><span>p90${cold ? `, worst ${esc(cold.worst)} ms` : ''}</span></div>
    <div class="stat"><b>${pkg ? `${(pkg.bytes / 1024 / 1024).toFixed(1)} MB` : 'n/a'}</b><span>${pkg ? `function.zip, ${num(pkg.bytes)} bytes at ${esc(pkg.commit)}` : 'package not built'}</span></div>
  </div>
  <p class="note">platform.initReport in <code>${SESSION_GROUP}</code>, rehearsal window plus 5 min either side.${lcold ? ` Live game, last 7 days: ${esc(lcold.inits)} cold starts, median ${esc(lcold.p50)} ms, p90 ${esc(lcold.p90)} ms, worst ${esc(lcold.worst)} ms.` : ''}</p>
</section>
<section><h2>Slide 13 &middot; Active CPU billing</h2>
  <div class="stats">
    <div class="stat"><b>${share ? `${share}%` : 'n/a'}</b><span>of environment uptime spent on CPU</span></div>
    <div class="stat"><b>${cpu ? num(cpu.cpu) : 'n/a'}</b><span>ms of CPU</span></div>
    <div class="stat"><b>${cpu ? `${(Number(cpu.up) / 3_600_000).toFixed(1)} h` : 'n/a'}</b><span>${cpu ? `${num(cpu.up)} ms up, ${esc(cpu.envs)} environments, ${num(cpu.reqs)} requests` : ''}</span></div>
  </div>
  <p class="note">platform.invokeReport in <code>${LIVE_GROUP}</code>, ${esc(liveWindow.start.slice(0, 10))} to ${esc(liveWindow.end.slice(0, 10))}. Only environments that have shut down are counted.</p>
</section>
<section><h2>Pricing</h2>
  <table><thead><tr><th>Workload</th><th>Envs</th><th>Requests</th><th>vCPU-s</th><th>GB-s</th><th>vCPU $</th><th>Memory $</th><th>Requests $</th><th>Total $</th></tr></thead><tbody>
  ${[['Rehearsal (lambdaline-reinvent)', sessionCost], ['Live game, last 7 days', liveCost]].map(([name, c]) => c ? `<tr><td>${name}</td><td>${esc(c.envs)}</td><td>${num(c.requestCount)}</td><td>${c.vcpuSeconds.toFixed(1)}</td><td>${num(Math.round(c.gbSeconds))}</td><td>${usd(c.vcpu)}</td><td>${usd(c.memory)}</td><td>${usd(c.requests)}</td><td><b>${usd(c.total)}</b></td></tr>`
    : `<tr><td>${name}</td><td colspan="8">no shut-down environments yet: invokeReport is written when an environment stops, so rerun with <code>--from</code> in about an hour</td></tr>`).join('')}
  ${liveCost ? `<tr><td>Live game, 30-day projection</td><td></td><td>${num(Math.round(liveCost.requestCount * 30 / 7))}</td><td></td><td></td><td>${usd(liveCost.vcpu * 30 / 7)}</td><td>${usd(liveCost.memory * 30 / 7)}</td><td>${usd(liveCost.requests * 30 / 7)}</td><td><b>${usd(liveCost.total * 30 / 7)}</b></td></tr>` : ''}
  </tbody></table>
  <p class="note">Rates: $${PRICES.vcpuSecond} per vCPU-second of active CPU, $${PRICES.gbSecond} per GB-second of memory, $${PRICES.perMillionRequests} per million requests (${esc(PRICES.source)}). The copies run in ${REGION}, where rates may differ; set <code>PRICE_VCPU_SECOND</code>, <code>PRICE_GB_SECOND</code> and <code>PRICE_PER_MILLION_REQUESTS</code> to use other rates.</p>
  <p class="note">From platform.invokeReport: active CPU is totalCpuTimeMs, memory is each environment's maxMemoryUsageMb for its whole uptime (an upper bound, since billing uses consumed memory), requests is totalRequests. A viewer's stream counts as one request however long it stays open. Free tier, data transfer, CloudWatch Logs and DynamoDB are not included.</p>
</section>
<p class="note">Generated ${esc(new Date().toISOString())} by bench.mjs. Raw snapshots: rehearsal.jsonl next to this file.</p>
</main></body></html>`;
}

// ---- main ------------------------------------------------------------------------------
const errors = [];
let rows;
let window;
if (from) {
  rows = readSnapshots(from);
  writeFileSync(join(outDir, 'rehearsal.jsonl'), readFileSync(from));
  window = { start: rows[0].at, end: rows.at(-1).at };
  log(`using ${rows.length} saved snapshots from ${from}`);
} else {
  const r = await rehearsal();
  rows = readSnapshots(r.file);
  window = { start: r.start.toISOString(), end: r.end.toISOString() };
}
if (rows.length === 0) throw new Error('no snapshots to report on');

const pad = 5 * 60_000;
const sessionWindow = [new Date(Date.parse(window.start) - pad), new Date(Date.parse(window.end) + pad)];
const liveEnd = new Date();
const liveStart = new Date(liveEnd.getTime() - 7 * 86_400_000);
log('running Logs Insights queries');
const settle = (p, what) => p.catch((e) => { errors.push(`${what}: ${e.message.split('\n')[0]}`); return null; });
// invokeReport lines arrive when environments shut down, after the rehearsal, so look up to now.
const [sessionCold, sessionCpu, liveCold, liveCpu, pkg] = await Promise.all([
  settle(insights('cold', SESSION_GROUP, ...sessionWindow), 'cold start query'),
  settle(insights('cpu', SESSION_GROUP, sessionWindow[0], new Date()), 'rehearsal cost query'),
  settle(insights('cold', LIVE_GROUP, liveStart, liveEnd), 'live cold start query'),
  settle(insights('cpu', LIVE_GROUP, liveStart, liveEnd), 'CPU query'),
  flag('--no-package') ? Promise.resolve(null) : settle(packageSize(), 'npm run package'),
]);

const html = report({ rows, window, sessionCold, sessionCpu, liveCold, liveCpu, pkg, errors,
  liveWindow: { start: liveStart.toISOString(), end: liveEnd.toISOString() } });
const out = join(outDir, 'report.html');
writeFileSync(out, html);
log(`report: ${out}`);
if (errors.length) log(`problems: ${errors.join('; ')}`);
if (!flag('--no-open')) spawn('open', [out], { stdio: 'ignore', detached: true }).unref();
