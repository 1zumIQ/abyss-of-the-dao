import { describe, expect, it } from '@jest/globals';
import path from 'node:path';
import {
  aggregateMetrics,
  hasBenchmarkFailures,
  isPathInsideRoot,
  parseArgs,
  parsePositiveInt,
  renderReport,
  resolveBenchmarkVariants,
  resolveTermWidgetBuildEntries,
  stats,
  VARIANTS,
  type RunResult,
} from './run-streaming-perf-compare';

describe('run-streaming-perf-compare helpers', () => {
  describe('parsePositiveInt / parseArgs', () => {
    it('parses defaults and validates integers', () => {
      expect(parseArgs([])).toEqual({
        skipBuild: false,
        keepWorktrees: false,
        runs: 3,
        history: 8,
        chunk: 12,
        interval: 0,
        chars: 1800,
        fade: false,
        settle: 150,
      });

      expect(parseArgs(['--skip-build', '--keep-worktrees', '--fade', '--runs=2', '--history', '4'])).toMatchObject({
        skipBuild: true,
        keepWorktrees: true,
        fade: true,
        runs: 2,
        history: 4,
      });
    });

    it('rejects invalid numeric CLI args', () => {
      expect(() => parsePositiveInt('--runs', 'nope')).toThrow(/integer/);
      expect(() => parsePositiveInt('--runs', undefined)).toThrow(/Missing value/);
      expect(() => parsePositiveInt('--chunk', '0', { min: 1 })).toThrow(/>= 1/);
      expect(() => parseArgs(['--runs', '0'])).toThrow();
      expect(() => parseArgs(['--chars', '10'])).toThrow();
      expect(() => parseArgs(['--unknown'])).toThrow(/Unknown argument/);
    });
  });

  describe('isPathInsideRoot', () => {
    it('rejects prefix siblings and parent escapes', () => {
      const root = path.resolve('/tmp/serve');
      expect(isPathInsideRoot(root, path.resolve('/tmp/serve/index.html'))).toBe(true);
      expect(isPathInsideRoot(root, path.resolve('/tmp/serve'))).toBe(true);
      expect(isPathInsideRoot(root, path.resolve('/tmp/serve-evil/secret'))).toBe(false);
      expect(isPathInsideRoot(root, path.resolve('/tmp/serve/../serve-evil/x'))).toBe(false);
      expect(isPathInsideRoot(root, path.resolve('/tmp/other'))).toBe(false);
    });
  });

  describe('stats / aggregateMetrics', () => {
    it('computes mean min max and aggregates harness-shaped metrics', () => {
      expect(stats([1, 3, 5])).toEqual({ mean: 3, min: 1, max: 5 });
      expect(stats([])).toEqual({ mean: 0, min: 0, max: 0 });

      const sample = {
        stream: { durationMs: 100 },
        widgetWork: {
          tokenListenerTotalMs: 10,
          postWriteCommitTotalMs: 20,
          framePacingTotalMs: 80,
          measuredPipelineTotalMs: 30,
        },
        longTasks: { totalDurationMs: 0, count: 0 },
        frames: { p95FrameMs: 9, jankOver32ms: 0 },
        hostWrite: { totalMs: 5 },
        mutations: {
          duringStream: 1000,
          daoTermAddsDuringStream: 200,
          daoTermRemovalsDuringStream: 190,
        },
        highlights: { finalTermCount: 20, streamTermCount: 8 },
      };

      const agg = aggregateMetrics([sample, { ...sample, stream: { durationMs: 200 } }]);
      expect(agg.runs).toBe(2);
      expect(agg.streamDurationMs).toEqual({ mean: 150, min: 100, max: 200 });
      expect(agg.tokenListenerTotalMs.mean).toBe(10);
      expect(agg.measuredPipelineTotalMs.mean).toBe(30);
      expect(agg.mutationsDuringStream.mean).toBe(1000);
      expect(() => aggregateMetrics([
        { ...sample, frames: { p95FrameMs: '9', jankOver32ms: 0 } },
      ])).toThrow();
      expect(() => aggregateMetrics([
        { ...sample, frames: { p95FrameMs: 9, jankOver32ms: 0.5 } },
      ])).toThrow();
    });
  });

  describe('hasBenchmarkFailures / renderReport', () => {
    const baseResult = (overrides: Partial<RunResult> = {}): RunResult => ({
      variantId: 'x',
      label: 'X',
      ref: 'HEAD',
      resolvedSha: 'abc123456789',
      dirty: false,
      widgetBytes: { loaderMin: 1, runtimeMin: 2 },
      runs: [{ stream: { durationMs: 1 }, widgetWork: { tokenListenerTotalMs: 1, postWriteCommitTotalMs: 1, framePacingTotalMs: 1, measuredPipelineTotalMs: 2 }, longTasks: { totalDurationMs: 0, count: 0 }, frames: { p95FrameMs: 1, jankOver32ms: 0 }, hostWrite: { totalMs: 0 }, mutations: { duringStream: 1, daoTermAddsDuringStream: 1, daoTermRemovalsDuringStream: 1 }, highlights: { finalTermCount: 1, streamTermCount: 1 } }],
      runErrors: [],
      aggregate: aggregateMetrics([{
        stream: { durationMs: 1 },
        widgetWork: { tokenListenerTotalMs: 1, postWriteCommitTotalMs: 1, framePacingTotalMs: 1, measuredPipelineTotalMs: 2 },
        longTasks: { totalDurationMs: 0, count: 0 },
        frames: { p95FrameMs: 1, jankOver32ms: 0 },
        hostWrite: { totalMs: 0 },
        mutations: { duringStream: 1, daoTermAddsDuringStream: 1, daoTermRemovalsDuringStream: 1 },
        highlights: { finalTermCount: 1, streamTermCount: 1 },
      }]),
      ...overrides,
    });

    it('flags incomplete or errored variants', () => {
      expect(hasBenchmarkFailures([baseResult()], 1)).toBe(false);
      expect(hasBenchmarkFailures([baseResult({ runs: [] , aggregate: null })], 1)).toBe(true);
      expect(hasBenchmarkFailures([baseResult({ error: 'boom' })], 1)).toBe(true);
      expect(hasBenchmarkFailures([baseResult({ runErrors: ['run 1: x'] })], 1)).toBe(true);
      expect(hasBenchmarkFailures([baseResult()], 2)).toBe(true);
    });

    it('renders failure section and project-relative re-run instructions', () => {
      const md = renderReport({
        generatedAt: '2026-07-09T00:00:00.000Z',
        host: { platform: 'darwin', arch: 'arm64', node: 'v24', cwd: '/repo', esbuildVersion: '0.28.0' },
        harnessConfig: {
          historyCount: 8,
          chunkSize: 12,
          intervalMs: 0,
          chars: 1800,
          fade: false,
          settleMs: 150,
        },
        results: [baseResult({
          label: 'broken',
          error: 'incomplete',
          aggregate: null,
          runs: [],
          runErrors: ['run 1: fail'],
        })],
      });

      expect(md).toContain('## Failures');
      expect(md).toContain('broken');
      expect(md).toContain('pnpm perf:streaming-compare');
      expect(md).toContain('# from the checkout whose current working tree should be measured');
      expect(md).not.toContain('feat/streaming-incremental-scan');
      expect(md).toContain('awaited `STREAM_TOKEN_RECEIVED` listeners only');
      expect(md).toContain('esbuild');
    });

    it('warns when variants benchmark different term coverage', () => {
      const first = baseResult({ label: 'first' });
      const secondAggregate = {
        ...first.aggregate!,
        streamTermCount: { mean: 2, min: 2, max: 2 },
      };
      const md = renderReport({
        generatedAt: '2026-07-09T00:00:00.000Z',
        host: { platform: 'darwin', arch: 'arm64', node: 'v24', cwd: '/repo', esbuildVersion: '0.28.0' },
        harnessConfig: {
          historyCount: 8,
          chunkSize: 12,
          intervalMs: 0,
          chars: 1800,
          fade: true,
          settleMs: 150,
        },
        results: [first, baseResult({ label: 'second', aggregate: secondAggregate })],
      });

      expect(md).toContain('Coverage warning');
      expect(md).toContain('different workloads');
    });

    it('compares origin/main, committed HEAD, and the current working tree', () => {
      expect(VARIANTS.map((variant) => variant.id)).toEqual([
        'origin-main',
        'local-head',
        'local-working-tree',
      ]);
      expect(VARIANTS.map((variant) => variant.source)).toEqual([
        'ref',
        'ref',
        'working-tree',
      ]);
      expect(VARIANTS.map((variant) => variant.ref)).toEqual(['origin/main', 'HEAD', 'HEAD']);
      expect(resolveBenchmarkVariants({
        originMainSha: 'origin',
        headSha: 'head',
        workingTreeDirty: true,
      }).map((variant) => variant.id)).toEqual([
        'origin-main',
        'local-head',
        'local-working-tree',
      ]);
      expect(resolveBenchmarkVariants({
        originMainSha: 'origin',
        headSha: 'head',
        workingTreeDirty: false,
      }).map((variant) => variant.id)).toEqual([
        'origin-main',
        'local-working-tree',
      ]);
      expect(resolveBenchmarkVariants({
        originMainSha: 'same',
        headSha: 'same',
        workingTreeDirty: true,
      }).map((variant) => variant.id)).toEqual([
        'origin-main',
        'local-working-tree',
      ]);
      expect(resolveBenchmarkVariants({
        originMainSha: 'same',
        headSha: 'same',
        workingTreeDirty: false,
      }).map((variant) => variant.id)).toEqual(['origin-main']);
    });
  });

  describe('resolveTermWidgetBuildEntries', () => {
    const root = path.resolve('/repo');

    it('uses the modular layout for the migrated working tree', () => {
      const files = new Set([
        path.join(root, 'src/modules/catalog/terms/widget/entrypoint/loader.ts'),
        path.join(root, 'scripts/catalog/terms/widget-runtime-entrypoint.ts'),
      ]);

      expect(resolveTermWidgetBuildEntries(root, (pathname) => files.has(pathname)))
        .toEqual({
          layout: 'modular',
          loader: path.join(root, 'src/modules/catalog/terms/widget/entrypoint/loader.ts'),
          runtime: path.join(root, 'scripts/catalog/terms/widget-runtime-entrypoint.ts'),
        });
    });

    it('uses legacy paths when benchmarking an unmigrated ref', () => {
      const files = new Set([
        path.join(root, 'src/widget/daoyuan-term-widget-loader.ts'),
        path.join(root, 'src/widget/daoyuan-term-widget.ts'),
      ]);

      expect(resolveTermWidgetBuildEntries(root, (pathname) => files.has(pathname)))
        .toEqual({
          layout: 'legacy',
          loader: path.join(root, 'src/widget/daoyuan-term-widget-loader.ts'),
          runtime: path.join(root, 'src/widget/daoyuan-term-widget.ts'),
        });
    });

    it('rejects a partial layout instead of mixing revisions', () => {
      const files = new Set([
        path.join(root, 'src/modules/catalog/terms/widget/entrypoint/loader.ts'),
        path.join(root, 'src/widget/daoyuan-term-widget.ts'),
      ]);

      expect(() => resolveTermWidgetBuildEntries(root, (pathname) => files.has(pathname)))
        .toThrow(/complete term Widget source layout/);
    });
  });
});
