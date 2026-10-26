import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';

import tailwindcss from '@tailwindcss/postcss';
import { build } from 'esbuild';
import { transform } from 'oxc-transform-react';
import postcss from 'postcss';

export type StaticReactSpa = Readonly<{
  origin: string;
  close: () => Promise<void>;
}>;

function contentType(path: string): string {
  if (extname(path) === '.css') return 'text/css; charset=utf-8';
  return 'text/javascript; charset=utf-8';
}

/** Compile the Workshop global stylesheet once so fixtures serve the same Tailwind output as the app. */
export async function compileWorkshopStyles(stylesheet: URL): Promise<string> {
  const source = await readFile(stylesheet, 'utf8');
  return (await postcss([tailwindcss()]).process(source, { from: fileURLToPath(stylesheet) })).css;
}

export async function startStaticReactSpa({
  directory = new URL('.', import.meta.url),
  conditions,
  stylesheet,
  compiledStyles,
  define,
}: {
  directory?: URL;
  conditions?: string[];
  stylesheet?: URL;
  compiledStyles?: string;
  define?: Readonly<Record<string, string>>;
} = {}): Promise<StaticReactSpa> {
  const [buildResult, html] = await Promise.all([
    build({
      absWorkingDir: fileURLToPath(directory),
      conditions,
      bundle: true,
      define: {
        'process.env': '{}',
        'process.env.NODE_ENV': JSON.stringify('test'),
        ...define,
      },
      entryNames: '[name]',
      entryPoints: { bundle: 'app.tsx', ...(stylesheet ? { styles: fileURLToPath(stylesheet) } : {}) },
      format: 'esm',
      jsx: 'automatic',
      outdir: 'out',
      platform: 'browser',
      // Wiki and Workshop both enable this compiler in their production builds.
      plugins: [{
        name: 'react-compiler',
        setup(bundle) {
          bundle.onLoad({ filter: /\.[jt]sx?$/ }, async ({ path }) => {
            if (path.includes('/node_modules/')) return undefined;
            const result = await transform(path, await readFile(path, 'utf8'), {
              jsx: { runtime: 'automatic' },
              reactCompiler: {},
            });
            if (result.fatal) return { errors: result.errors.map((error) => ({ text: error.message })) };
            return { contents: result.code, loader: 'js' };
          });
        },
      }],
      publicPath: '/',
      // The Cloudflare graph-layout provider imports its ELK worker with a Vite-style `?url` suffix.
      loader: { '.min.js': 'file' },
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
