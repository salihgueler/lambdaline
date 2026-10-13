// Run the API (tsx watch) and the Vite dev server together. Both bind loopback only.
import { spawn } from 'node:child_process';

const env = { ...process.env, AWS_LAMBDA_HTTP_ENDPOINT: '127.0.0.1:8787' };
const procs = [
  spawn('npx', ['tsx', 'watch', 'server/index.ts'], { stdio: 'inherit', env }),
  spawn('npx', ['vite', '--host', '127.0.0.1'], { stdio: 'inherit', env: process.env }),
];
const stop = () => procs.forEach((p) => p.kill('SIGTERM'));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
procs.forEach((p) => p.on('exit', stop));
