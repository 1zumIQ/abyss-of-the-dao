import { expect, test } from '@playwright/test';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isPathInsideRoot } from '../scripts/run-streaming-perf-compare';

const projectRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

/**
 * Smoke coverage for the ST-like streaming perf harness.
 * Uses its own static server — no Next webServer required.
 * Skip cleanly when widget/term-index builds are absent.
 */
const buildAvailability = resolveBuildAvailability();

test.describe('streaming perf harness', () => {
  test.setTimeout(180_000);

  test.skip(!buildAvailability.ok, buildAvailability.reason ?? 'widget build unavailable');

  test('completes a stream and exposes a full metrics schema', async ({ browser }) => {
    const serveRoot = materializeSmokeServeRoot();
    const server = await startStaticServer(serveRoot);

    try {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
      });
      const page = await context.newPage();

      const qs = new URLSearchParams({
        widget: '/builds/smoke/daoyuan-term-widget.min.js',
        label: 'smoke',
        history: '2',
        chunk: '24',
        interval: '0',
        chars: '400',
        settle: '80',
      });

      await page.goto(`http://127.0.0.1:${server.port}/streaming-perf-harness.html?${qs}`, {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
      });

      await page.waitForFunction(() => {
        const api = (window as unknown as { __daoyuanStreamingPerf__?: { done?: boolean } })
          .__daoyuanStreamingPerf__;
        return Boolean(api?.done);
      }, { timeout: 120_000 });

      const result = await page.evaluate(() => {
        const api = (window as unknown as {
          __daoyuanStreamingPerf__?: {
            error?: string | null;
            done?: boolean;
            metrics?: Record<string, unknown> | null;
          };
        }).__daoyuanStreamingPerf__;
        return {
          error: api?.error ?? null,
          done: Boolean(api?.done),
          metrics: api?.metrics ?? null,
        };
      });

      expect(result.error).toBeNull();
      expect(result.done).toBe(true);
      expect(result.metrics).toBeTruthy();

      const metrics = result.metrics as {
        stream: { durationMs: number; chunkCount: number; tokenEvents: number; chars: number };
        widgetWork: {
          tokenListenerTotalMs: number;
          postWriteCommitTotalMs: number;
          measuredPipelineTotalMs: number;
        };
        mutations: {
          total: number;
          historicalInstall: number;
          duringStream: number;
          postStream: number;
        };
        highlights: { finalTermCount: number; streamTermCount: number; historicalTermCount: number };
        longTasks: { supported: boolean; count: number };
        frames: { samples: number };
        config: { chunkSize: number; streamTextLength: number };
      };

      expect(metrics.stream.chunkCount).toBeGreaterThan(0);
      expect(metrics.stream.tokenEvents).toBe(metrics.stream.chunkCount);
      expect(metrics.stream.chars).toBe(400);
      // 400 chars / chunk 24 => ceil(400/24) = 17
      expect(metrics.stream.chunkCount).toBe(Math.ceil(400 / 24));
      expect(metrics.widgetWork.tokenListenerTotalMs).toBeGreaterThanOrEqual(0);
      expect(typeof metrics.widgetWork.postWriteCommitTotalMs).toBe('number');
      expect(metrics.highlights.finalTermCount).toBeGreaterThan(0);
      expect(metrics.highlights.streamTermCount).toBeGreaterThan(0);
      expect(metrics.highlights.historicalTermCount).toBeGreaterThan(0);
      // Mutation window: stream phase must not equal total (historical install exists).
      expect(metrics.mutations.historicalInstall).toBeGreaterThan(0);
      expect(metrics.mutations.duringStream).toBeGreaterThan(0);
      expect(metrics.mutations.total).toBeGreaterThan(metrics.mutations.duringStream);
      expect(
        metrics.mutations.historicalInstall
        + metrics.mutations.duringStream
        + metrics.mutations.postStream,
      ).toBeLessThanOrEqual(metrics.mutations.total);
      expect(metrics.frames.samples).toBeGreaterThan(0);
      expect(typeof metrics.longTasks.supported).toBe('boolean');

      await context.close();
    } finally {
      await server.close();
    }
  });

  test('fade path still completes with metrics', async ({ browser }) => {
    const serveRoot = materializeSmokeServeRoot();
    const server = await startStaticServer(serveRoot);

    try {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
      });
      const page = await context.newPage();

      const qs = new URLSearchParams({
        widget: '/builds/smoke/daoyuan-term-widget.min.js',
        label: 'smoke-fade',
        history: '1',
        chunk: '40',
        interval: '0',
        chars: '240',
        settle: '60',
        fade: '1',
      });

      await page.goto(`http://127.0.0.1:${server.port}/streaming-perf-harness.html?${qs}`, {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
      });

      await page.waitForFunction(() => {
        const api = (window as unknown as { __daoyuanStreamingPerf__?: { done?: boolean } })
          .__daoyuanStreamingPerf__;
        return Boolean(api?.done);
      }, { timeout: 120_000 });

      const result = await page.evaluate(() => {
        const api = (window as unknown as {
          __daoyuanStreamingPerf__?: {
            error?: string | null;
            metrics?: {
              config?: { fadeIn?: boolean };
              stream?: { chunkCount?: number };
              highlights?: { finalTermCount?: number };
            } | null;
          };
        }).__daoyuanStreamingPerf__;
        return {
          error: api?.error ?? null,
          metrics: api?.metrics ?? null,
        };
      });

      expect(result.error).toBeNull();
      expect(result.metrics?.config?.fadeIn).toBe(true);
      expect(result.metrics?.stream?.chunkCount ?? 0).toBeGreaterThan(0);
      expect(result.metrics?.highlights?.finalTermCount ?? 0).toBeGreaterThan(0);

      await context.close();
    } finally {
      await server.close();
    }
  });
});

function resolveBuildAvailability(): { ok: boolean; reason?: string } {
  try {
    resolveWidgetSourceDir();
    resolveTermIndexSource();
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

function materializeSmokeServeRoot(): string {
  const serveRoot = path.join(projectRoot, 'scratch', 'streaming-perf', 'e2e-smoke-serve');
  fs.rmSync(serveRoot, { recursive: true, force: true });
  fs.mkdirSync(path.join(serveRoot, 'builds', 'smoke'), { recursive: true });

  fs.copyFileSync(
    path.join(projectRoot, 'public', 'scripts', 'streaming-perf-harness.html'),
    path.join(serveRoot, 'streaming-perf-harness.html'),
  );

  const widgetSource = resolveWidgetSourceDir();
  for (const file of [
    'daoyuan-term-widget.min.js',
    'daoyuan-term-widget.runtime.min.js',
    'daoyuan-term-widget.js',
    'daoyuan-term-widget.runtime.js',
  ]) {
    const from = path.join(widgetSource, file);
    if (fs.existsSync(from)) {
      fs.copyFileSync(from, path.join(serveRoot, 'builds', 'smoke', file));
    }
  }

  const termIndexSource = resolveTermIndexSource();
  fs.cpSync(termIndexSource, path.join(serveRoot, 'builds', 'smoke', 'term-index'), { recursive: true });

  const required = [
    path.join(serveRoot, 'builds', 'smoke', 'daoyuan-term-widget.min.js'),
    path.join(serveRoot, 'builds', 'smoke', 'daoyuan-term-widget.runtime.min.js'),
    path.join(serveRoot, 'builds', 'smoke', 'term-index', 'latest.json'),
  ];
  for (const file of required) {
    if (!fs.existsSync(file)) {
      throw new Error(`smoke serve missing ${file}`);
    }
  }

  return serveRoot;
}

function resolveWidgetSourceDir(): string {
  const candidates = [
    path.join(projectRoot, 'scratch', 'streaming-perf', 'builds', 'local-main'),
    path.join(projectRoot, 'scratch', 'streaming-perf', 'builds', 'origin-main'),
    path.join(projectRoot, 'public', 'scripts', 'prod', 'latest'),
    path.join(projectRoot, '..', 'daoyuan', 'public', 'scripts', 'prod', 'latest'),
  ];
  for (const candidate of candidates) {
    if (
      fs.existsSync(path.join(candidate, 'daoyuan-term-widget.min.js'))
      && fs.existsSync(path.join(candidate, 'daoyuan-term-widget.runtime.min.js'))
    ) {
      return candidate;
    }
  }
  throw new Error('No widget build found (run pnpm perf:streaming-compare or pnpm build:script first)');
}

function resolveTermIndexSource(): string {
  const candidates = [
    path.join(projectRoot, 'public', 'scripts', 'prod', 'latest', 'term-index'),
    path.join(projectRoot, '..', 'daoyuan', 'public', 'scripts', 'prod', 'latest', 'term-index'),
    path.join(projectRoot, 'scratch', 'streaming-perf', 'builds', 'local-main', 'term-index'),
    path.join(projectRoot, 'scratch', 'streaming-perf', 'builds', 'origin-main', 'term-index'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, 'latest.json'))) {
      return candidate;
    }
  }
  throw new Error('No term-index found (run pnpm build:script first)');
}

function startStaticServer(root: string): Promise<{ port: number; close(): Promise<void> }> {
  const resolvedRoot = path.resolve(root);
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    let pathname = decodeURIComponent(url.pathname);
    if (pathname.endsWith('/')) {
      pathname = `${pathname}index.html`;
    }
    const filePath = path.resolve(path.join(resolvedRoot, pathname));
    if (!isPathInsideRoot(resolvedRoot, filePath) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404).end('not found');
      return;
    }
    const ext = path.extname(filePath);
    const type = ext === '.html'
      ? 'text/html; charset=utf-8'
      : ext === '.js'
        ? 'text/javascript; charset=utf-8'
        : ext === '.json'
          ? 'application/json; charset=utf-8'
          : 'application/octet-stream';
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
    fs.createReadStream(filePath).pipe(res);
  });

  return new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address() as AddressInfo;
      resolve({
        port: address.port,
        close: () => new Promise<void>((closeResolve) => server.close(() => closeResolve())),
      });
    }).once('error', reject);
  });
}
