import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage } from 'node:http';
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

/**
 * A fixture compilation is a pure function of its request: every input that
 * is not the checkout itself is a field here, so identical requests may share
 * one result.
 */
type CompileRequest =
  | Readonly<{ kind: 'styles'; stylesheet: string; base: string; optimize: boolean }>
  | Readonly<{
    kind: 'spa';
    directory: string;
    conditions: readonly string[] | null;
    define: readonly (readonly [string, string])[];
  }>;
type CompiledAssets = readonly (readonly [string, Uint8Array])[];

/** Set by the compiler a Playwright run starts in its global setup. */
const COMPILER_ORIGIN_VARIABLE = 'DAOYUAN_BROWSER_FIXTURE_COMPILER';

function contentType(path: string): string {
  if (extname(path) === '.css') return 'text/css; charset=utf-8';
  return 'text/javascript; charset=utf-8';
}

async function compileStyles(request: Extract<CompileRequest, { kind: 'styles' }>): Promise<string> {
  const source = await readFile(request.stylesheet, 'utf8');
  const plugin = tailwindcss({ base: request.base, optimize: request.optimize });
  return (await postcss([plugin]).process(source, { from: request.stylesheet })).css;
}

async function compileSpa(request: Extract<CompileRequest, { kind: 'spa' }>): Promise<CompiledAssets> {
  const result = await build({
    absWorkingDir: request.directory,
    conditions: request.conditions === null ? undefined : [...request.conditions],
    bundle: true,
    define: {
      'process.env': '{}',
      'process.env.NODE_ENV': JSON.stringify('test'),
      ...Object.fromEntries(request.define),
    },
    entryNames: '[name]',
    entryPoints: { bundle: 'app.tsx' },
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
          const transformed = await transform(path, await readFile(path, 'utf8'), {
            jsx: { runtime: 'automatic' },
            reactCompiler: {},
          });
          if (transformed.fatal) return { errors: transformed.errors.map((error) => ({ text: error.message })) };
          return { contents: transformed.code, loader: 'js' };
        });
      },
    }],
    publicPath: '/',
    // The Cloudflare graph-layout provider imports its ELK worker with a Vite-style `?url` suffix. No fixture serves
    // web fonts, so a stylesheet that declares them leaves text in their fallback faces.
    external: ['*.woff2?no-inline'],
    loader: { '.min.js': 'file' },
    sourcemap: 'inline',
    target: 'es2022',
    write: false,
  });
  return result.outputFiles.map((output) => [`/${output.path.split('/').at(-1)}`, output.contents] as const);
}

/** The compiler's response body: CSS text, or a SPA's assets that `decodeAssets` reverses. */
async function encode(request: CompileRequest): Promise<string> {
  if (request.kind === 'styles') return compileStyles(request);
  const assets = await compileSpa(request);
  return JSON.stringify(assets.map(([path, contents]) => [path, Buffer.from(contents).toString('base64')]));
}

function decodeAssets(body: string): CompiledAssets {
  return (JSON.parse(body) as [string, string][])
    .map(([path, contents]) => [path, Buffer.from(contents, 'base64')] as const);
}

/** Asks the run's shared compiler; undefined outside a Playwright run that started one. */
async function requestCompilation(request: CompileRequest): Promise<string | undefined> {
  const compiler = process.env[COMPILER_ORIGIN_VARIABLE];
  if (!compiler) return undefined;
  const response = await fetch(compiler, { method: 'POST', body: JSON.stringify(request) });
  if (!response.ok) throw new Error(`Browser fixture compilation failed: ${await response.text()}`);
  return response.text();
}

/** Compile a fixture-owned stylesheet, including its Tailwind sources. */
export async function compileFixtureStyles(stylesheet: URL): Promise<string> {
  const request = {
    kind: 'styles',
    stylesheet: fileURLToPath(stylesheet),
    base: process.cwd(),
    // Tailwind's own default, made an explicit input.
    optimize: process.env.NODE_ENV === 'production',
  } as const;
  return await requestCompilation(request) ?? compileStyles(request);
}

export async function startStaticReactSpa({
  directory,
  conditions,
  compiledStyles,
  define,
}: {
  directory: URL;
  conditions?: string[];
  compiledStyles?: string;
  define?: Readonly<Record<string, string>>;
}): Promise<StaticReactSpa> {
  const request = {
    kind: 'spa',
    directory: fileURLToPath(directory),
    conditions: conditions ?? null,
    define: Object.entries(define ?? {}).sort(([left], [right]) => left.localeCompare(right)),
  } as const;
  const [outputs, html] = await Promise.all([
    requestCompilation(request).then((body) => (body === undefined ? compileSpa(request) : decodeAssets(body))),
    readFile(new URL('index.html', directory)),
  ]);
  const assets = new Map(outputs);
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

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request as AsyncIterable<Uint8Array>) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * Playwright global setup: one compiler for the whole run. Spec files build
 * their fixtures in separate worker processes, often at the same moment; this
 * process compiles each distinct request once and every worker receives that
 * result. The results live only for the run, so the next run compiles the
 * checkout as it is then.
 */
export default async function startBrowserFixtureCompiler(): Promise<() => Promise<void>> {
  const results = new Map<string, Promise<string>>();
  const server = createServer((incoming, outgoing) => {
    void (async () => {
      const body = await readBody(incoming);
      const request = JSON.parse(body) as CompileRequest;
      let result = results.get(body);
      if (!result) {
        result = encode(request);
        // A failed compilation is not reused: the next request reports its own error.
        result.catch(() => results.delete(body));
        results.set(body, result);
      }
      const encoded = await result;
      outgoing.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      outgoing.end(encoded);
    })().catch((error: unknown) => {
      outgoing.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      outgoing.end(error instanceof Error ? error.stack ?? error.message : String(error));
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.listen(0, '127.0.0.1', resolve).once('error', reject);
  });
  const address = server.address() as AddressInfo;
  process.env[COMPILER_ORIGIN_VARIABLE] = `http://127.0.0.1:${address.port}`;
  return async () => {
    delete process.env[COMPILER_ORIGIN_VARIABLE];
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  };
}
