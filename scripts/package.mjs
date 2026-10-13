// Build dist/function.zip: index.js at the root, the client next to it.
import { execFileSync } from 'node:child_process';
import { rmSync, statSync, writeFileSync } from 'node:fs';

writeFileSync('dist/package.json', JSON.stringify({ type: 'module' }) + '\n');
rmSync('dist/function.zip', { force: true });
execFileSync('zip', ['-q', '-r', '-X', 'function.zip', 'index.js', 'package.json', 'client'], { cwd: 'dist', stdio: 'inherit' });
console.log(`dist/function.zip ${(statSync('dist/function.zip').size / 1024).toFixed(0)} KiB`);
