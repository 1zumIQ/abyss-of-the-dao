import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';

export type StaticReactSpa = Readonly<{
  origin: string;
  close: () => Promise<void>;
}>;

function contentType(path: string): string {
  if (extname(path) === '.css') return 'text/css; charset=utf-8';
  return 'text/javascript; charset=utf-8';
}

export async function startStaticReactSpa({
  directory = new URL('.', import.meta.url),
  conditions,
  stylesheet,
  compiledStyles,
}: { directory?: URL; conditions?: string[]; stylesheet?: URL; compiledStyles?: string } = {}): Promise<StaticReactSpa> {
  const [buildResult, html] = await Promise.all([
    build({
      absWorkingDir: fileURLToPath(directory),
      conditions,
      bundle: true,
      define: {
        'process.env': '{}',
        'process.env.NODE_ENV': JSON.stringify('test'),
      },
      entryNames: '[name]',
      entryPoints: { bundle: 'app.tsx', ...(stylesheet ? { styles: fileURLToPath(stylesheet) } : {}) },
      format: 'esm',
      jsx: 'automatic',
      outdir: 'out',
      platform: 'browser',
      sourcemap: 'inline',
      target: 'es2022',
      write: false,
    }),
    readFile(new URL('index.html', directory)),
  ]);
  const assets = new Map(buildResult.outputFiles.map((output) => [
    `/${output.path.split('/').at(-1)}`,
    output.contents,
  ]));
  if (compiledStyles !== undefined) assets.set('/styles.css', Buffer.from(compiledStyles));
  if (!assets.has('/bundle.js')) {
    throw new Error('React browser fixture did not produce bundle.js');
  }

  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Robots-Tag', 'noindex, nofollow');

    const asset = assets.get(url.pathname);
    if (asset) {
      response.writeHead(200, { 'Content-Type': contentType(url.pathname) });
      response.end(asset);
      return;
    }
    if (url.pathname === '/favicon.ico') {
      response.writeHead(204);
      response.end();
      return;
    }
    if (url.pathname.startsWith('/bundle.')) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('not found');
      return;
    }

    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end(html);
  });

  await new Promise<void>((resolve, reject) => {
    server.listen(0, '127.0.0.1', resolve).once('error', reject);
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    throw new Error('React browser fixture did not bind a TCP port');
  }

  return {
    origin: `http://127.0.0.1:${(address as AddressInfo).port}`,
    close: () => new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    }),
  };
}
