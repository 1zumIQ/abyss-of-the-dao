import type { IncomingMessage } from 'node:http';
import path from 'node:path';
import { chromium, type Page } from '@playwright/test';
import { createServer } from 'vite';

const workspace = path.resolve(import.meta.dirname, '../..');
const repository = path.resolve(workspace, '../..');
/** Everything that these programs make on the way lies in here, and Git ignores it. */
export const MADE = path.join(repository, '.daoyuan/world-map');

/** Takes what a page hands in (`give` in `gpu.ts`), one after the other. The page goes on once each is taken. */
type Take = (bytes: Buffer, note: unknown) => Promise<void> | void;

async function bytesOf(request: IncomingMessage) {
  const parts: Buffer[] = [];
  for await (const part of request) parts.push(part as Buffer);
  return Buffer.concat(parts);
}

/** Serves the pages of this workspace while `use` is at work. */
export async function served<Result>(page: string, use: (url: string) => Promise<Result>, take?: Take): Promise<Result> {
  const server = await createServer({
    root: workspace, configFile: false, logLevel: 'error', cacheDir: path.join(MADE, 'vite'), worker: { format: 'es' },
    server: { host: '127.0.0.1', hmr: false, watch: null, fs: { allow: [repository] } },
    plugins: [{
      name: 'given',
      configureServer({ middlewares }) {
        middlewares.use('/given', (request, response, next) => {
          bytesOf(request).then((bytes) => take?.(bytes, JSON.parse(decodeURIComponent(request.url?.split('?')[1] ?? 'null')))).then(() => { response.end(); }, next);
        });
      },
    }],
  });
  try {
    await server.listen();
    return await use(new URL(page, server.resolvedUrls?.local[0]).href);
  } finally {
    await server.close();
  }
}

/**
 * Opens a page of this workspace in Chromium with a graphics card, for what only a browser can work out or show, and closes
 * both when `use` is done with it. What goes wrong on the page goes wrong here as well.
 */
export const onPage = <Result>(page: string, use: (page: Page) => Promise<Result>, { viewport = { width: 800, height: 600 }, take }: Readonly<{ viewport?: { width: number; height: number }; take?: Take }> = {}) => served(page, async (url) => {
  const browser = await chromium.launch({
    args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'],
  });
  try {
    const opened = await browser.newPage({ viewport });
    const failed = new Promise<never>((_, reject) => { opened.on('pageerror', reject); });
    opened.on('console', (message) => { if (message.type() === 'error') console.error(message.text()); });
    await opened.goto(url);
    return await Promise.race([use(opened), failed]);
  } finally {
    await browser.close();
  }
}, take);

type Work = (...given: never[]) => Promise<void>;
/**
 * Has a module of this folder work on a page with a graphics card: calls one of its functions with what can be told as JSON. What that hands to `give` comes to `take`.
 *
 *     await onGpu<typeof import('./solver')>('dragon/fire/solver.ts', 'bake', [fire], (bytes) => { … });
 */
export const onGpu = <Module extends Readonly<Record<Name, Work>>, Name extends string = keyof Module & string>(module: string, name: Name, given: Parameters<Module[Name]>, take: Take) => onPage('tooling/kit/page.html', async (page) => {
  await page.evaluate(async ([from, work, values]) => { await (await import(from) as Record<string, (...all: unknown[]) => Promise<void>>)[work](...values); }, [`/tooling/${module}`, name, given as unknown[]] as const);
}, { take });
