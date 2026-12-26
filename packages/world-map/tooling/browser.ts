import path from 'node:path';
import { chromium, type Page } from '@playwright/test';
import { createServer } from 'vite';

const workspace = path.resolve(import.meta.dirname, '..');
const repository = path.resolve(workspace, '../..');
/** Everything that these programs make lies in here, and Git ignores it. */
export const MADE = path.join(repository, '.daoyuan/world-map');

/** Serves the pages of this workspace while `use` is at work. */
export async function served<Result>(page: string, use: (url: string) => Promise<Result>): Promise<Result> {
  const server = await createServer({
    root: workspace, configFile: false, logLevel: 'error', cacheDir: path.join(MADE, 'vite'), worker: { format: 'es' },
    server: { host: '127.0.0.1', hmr: false, watch: null, fs: { allow: [repository] } },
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
export const onPage = <Result>(page: string, use: (page: Page) => Promise<Result>, viewport = { width: 800, height: 600 }) => served(page, async (url) => {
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
});
