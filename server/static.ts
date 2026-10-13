/**
 * Serves the built client from the function's own package. Files are read
 * once per execution environment and kept in memory, with the Brotli copies
 * produced at build time.
 */
import { readFile, readdir } from 'node:fs/promises';
import { extname, join, relative } from 'node:path';
import type { Hono } from 'hono';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

interface Asset {
  body: Buffer;
  br: Buffer | null;
  type: string;
  immutable: boolean;
}

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(p)));
    else if (!p.endsWith('.br')) out.push(p);
  }
  return out;
}

export async function mountStatic(app: Hono, root: string): Promise<number> {
  let files: string[];
  try {
    files = await walk(root);
  } catch {
    console.warn(JSON.stringify({ msg: 'no client build found, serving API only', root }));
    return 0;
  }
  const assets = new Map<string, Asset>();
  const known = new Set(files.map((f) => `/${relative(root, f).split('\\').join('/')}`));
  const cache = new Map<string, Promise<Asset>>();

  function load(path: string): Promise<Asset> {
    let p = cache.get(path);
    if (!p) {
      p = (async () => {
        const file = join(root, path);
        const body = await readFile(file);
        const br = await readFile(`${file}.br`).catch(() => null);
        const asset = {
          body,
          br,
          type: TYPES[extname(file)] ?? 'application/octet-stream',
          immutable: path.startsWith('/assets/'),
        };
        assets.set(path, asset);
        return asset;
      })();
      cache.set(path, p);
    }
    return p;
  }

  app.get('*', async (c, next) => {
    const url = c.req.path;
    if (url.startsWith('/api/')) return next();
    const path = known.has(url) ? url : '/index.html'; // SPA fallback
    if (!known.has(path)) return next();
    const asset = await load(path);
    const useBr = asset.br !== null && (c.req.header('accept-encoding') ?? '').includes('br');
    const headers: Record<string, string> = {
      'content-type': asset.type,
      'cache-control': asset.immutable ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate',
      vary: 'accept-encoding',
      'x-content-type-options': 'nosniff',
    };
    if (path === '/index.html') {
      headers['content-security-policy'] =
        "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'self'";
      headers['referrer-policy'] = 'strict-origin-when-cross-origin';
    }
    if (useBr) headers['content-encoding'] = 'br';
    return c.body(new Uint8Array(useBr ? (asset.br as Buffer) : asset.body), 200, headers);
  });
  return known.size;
}
