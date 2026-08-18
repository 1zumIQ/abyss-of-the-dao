import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scriptReleaseManifestCodec } from '../tooling/script-release-manifest';
import { startStreamingStaticServer } from './streaming-static-server';

const projectRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

/**
 * Smoke coverage for the ST-like streaming perf harness.
 * Uses its own static server — no Next webServer required.
 */
const currentRelease = resolveCurrentRelease();

test.describe('streaming perf harness', () => {
  test.setTimeout(180_000);

  test('completes a stream and exposes a full metrics schema', async ({ browser }) => {
    const serveRoot = materializeSmokeServeRoot();
    const server = await startStreamingStaticServer(serveRoot);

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
    const server = await startStreamingStaticServer(serveRoot);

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

function resolveCurrentRelease(): Readonly<{ root: string }> {
  const root = path.join(projectRoot, 'public', 'scripts', 'prod', 'latest');
  const manifestPath = path.join(root, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`missing current Scripts manifest: ${manifestPath}`);
  }
  let manifest: ReturnType<typeof scriptReleaseManifestCodec.decode>;
  try {
    manifest = scriptReleaseManifestCodec.decode(JSON.parse(fs.readFileSync(manifestPath, 'utf8'))).data;
  } catch (error) {
    throw new Error(`invalid current Scripts manifest: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (manifest.channel !== 'prod' || !manifest.releaseId || !manifest.gitSha) {
    throw new Error('current Scripts manifest identity is invalid');
  }
  const requiredFiles = [
    manifest.files.loader,
    manifest.files.loaderMin,
    manifest.files.runtime,
    manifest.files.runtimeMin,
    manifest.files.termIndexLatest,
    ...manifest.files.termIndexes,
  ];
  for (const file of requiredFiles) {
    const pathname = path.resolve(root, file);
    if (!isPathInsideRelease(root, pathname) || !fs.existsSync(pathname) || fs.statSync(pathname).isDirectory()) {
      throw new Error(`current Scripts manifest closure is incomplete: ${file}`);
    }
  }
  return { root };
}

function isPathInsideRelease(root: string, pathname: string): boolean {
  const resolvedRoot = path.resolve(root);
  const resolvedPath = path.resolve(pathname);
  return resolvedPath === resolvedRoot || resolvedPath.startsWith(`${resolvedRoot}${path.sep}`);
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
  return currentRelease.root;
}

function resolveTermIndexSource(): string {
  return path.join(currentRelease.root, 'term-index');
}
