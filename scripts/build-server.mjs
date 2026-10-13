// Bundle the server into one ESM file and pre-compress the client build.
import { build } from 'esbuild';
import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { brotliCompressSync, constants } from 'node:zlib';

const t0 = performance.now();
await build({
  entryPoints: ['server/index.ts'],
  outfile: 'dist/index.js',
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'esm',
  minify: true,
  sourcemap: 'linked',
  legalComments: 'none',
  // Some AWS SDK internals still call require(); give the ESM bundle one.
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
});
const size = (await stat('dist/index.js')).size;
console.log(`server bundle: dist/index.js ${(size / 1024).toFixed(0)} KiB in ${(performance.now() - t0).toFixed(0)} ms`);

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else out.push(p);
  }
  return out;
}

let raw = 0;
let packed = 0;
for (const file of await walk('dist/client')) {
  if (!/\.(js|css|html|svg|json|txt|webmanifest)$/.test(file)) continue;
  const body = await readFile(file);
  const br = brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } });
  if (br.length < body.length * 0.9) {
    await writeFile(`${file}.br`, br);
    raw += body.length;
    packed += br.length;
  }
}
console.log(`brotli: ${(raw / 1024).toFixed(0)} KiB -> ${(packed / 1024).toFixed(0)} KiB`);
