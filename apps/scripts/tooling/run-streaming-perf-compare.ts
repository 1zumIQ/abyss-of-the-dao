/**
 * Build daoyuan-term-widget.min from `origin/main`, local committed HEAD, and
 * the current working tree when those sources differ, then benchmark
 * them under the SillyTavern-like streaming harness
 * (public/scripts/streaming-perf-harness.html).
 *
 * Usage:
 *   pnpm perf:streaming-compare
 *   pnpm exec tsx scripts/run-streaming-perf-compare.ts [--skip-build] [--runs 3]
 *
 * Caveat: temp worktrees may symlink this worktree's node_modules (shared esbuild)
 * for speed — matching workload is identical via shared term-index; bundle purity
 * for native deps is not a hard guarantee across refs.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser } from '@playwright/test';
import { z } from 'zod';

const scriptsAppRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const projectRoot = path.resolve(scriptsAppRoot, '../..');
const scratchRoot = path.join(projectRoot, 'scratch', 'streaming-perf');
const buildsRoot = path.join(scratchRoot, 'builds');
const serveRoot = path.join(scratchRoot, 'serve');
const resultsJsonPath = path.join(scratchRoot, 'results.json');
const reportMdPath = path.join(scratchRoot, 'REPORT.md');

const buildMetaSchema = z.object({
  resolvedSha: z.string().optional(),
  ref: z.string().optional(),
  dirty: z.boolean().optional(),
});

const nonNegativeMetricSchema = z.number().finite().nonnegative();
const nonNegativeIntegerMetricSchema = z.number().int().safe().nonnegative();
const aggregateMetricSchema = z.object({
  stream: z.object({ durationMs: nonNegativeMetricSchema }),
  widgetWork: z.object({
    tokenListenerTotalMs: nonNegativeMetricSchema,
    postWriteCommitTotalMs: nonNegativeMetricSchema,
    framePacingTotalMs: nonNegativeMetricSchema,
    measuredPipelineTotalMs: nonNegativeMetricSchema,
  }),
  longTasks: z.object({
    totalDurationMs: nonNegativeMetricSchema,
    count: nonNegativeIntegerMetricSchema,
  }),
  frames: z.object({
    p95FrameMs: nonNegativeMetricSchema,
    jankOver32ms: nonNegativeIntegerMetricSchema,
  }),
  hostWrite: z.object({ totalMs: nonNegativeMetricSchema }),
  mutations: z.object({
    duringStream: nonNegativeIntegerMetricSchema,
    daoTermAddsDuringStream: nonNegativeIntegerMetricSchema,
    daoTermRemovalsDuringStream: nonNegativeIntegerMetricSchema,
  }),
  highlights: z.object({
    finalTermCount: nonNegativeIntegerMetricSchema,
    streamTermCount: nonNegativeIntegerMetricSchema,
  }),
});

const streamingPerfMetricSchema = z.object({
  label: z.string(),
  widgetUrl: z.string(),
  config: z.object({
    historyCount: nonNegativeIntegerMetricSchema,
    chunkSize: nonNegativeIntegerMetricSchema,
    intervalMs: nonNegativeMetricSchema,
    streamTargetChars: nonNegativeIntegerMetricSchema,
    streamTextLength: nonNegativeIntegerMetricSchema,
    fadeIn: z.boolean(),
    settleMs: nonNegativeMetricSchema,
  }),
  stream: z.object({
    durationMs: nonNegativeMetricSchema,
    tokenEvents: nonNegativeIntegerMetricSchema,
    chunkCount: nonNegativeIntegerMetricSchema,
    chars: nonNegativeIntegerMetricSchema,
  }),
  widgetWork: z.object({
    tokenListenerTotalMs: nonNegativeMetricSchema,
    tokenListenerAvgMs: nonNegativeMetricSchema,
    postWriteCommitTotalMs: nonNegativeMetricSchema,
    postWriteCommitAvgMs: nonNegativeMetricSchema,
    framePacingTotalMs: nonNegativeMetricSchema,
    measuredPipelineTotalMs: nonNegativeMetricSchema,
  }),
  longTasks: z.object({
    supported: z.boolean(),
    count: nonNegativeIntegerMetricSchema,
    totalDurationMs: nonNegativeMetricSchema,
    maxDurationMs: nonNegativeMetricSchema,
  }),
  frames: z.object({
    samples: nonNegativeIntegerMetricSchema,
    avgFrameMs: nonNegativeMetricSchema,
    p50FrameMs: nonNegativeMetricSchema,
    p95FrameMs: nonNegativeMetricSchema,
    maxFrameMs: nonNegativeMetricSchema,
    jankOver32ms: nonNegativeIntegerMetricSchema,
    jankOver50ms: nonNegativeIntegerMetricSchema,
  }),
  mutations: z.object({
    total: nonNegativeIntegerMetricSchema,
    historicalInstall: nonNegativeIntegerMetricSchema,
    duringStream: nonNegativeIntegerMetricSchema,
    postStream: nonNegativeIntegerMetricSchema,
    daoTermAddsDuringStream: nonNegativeIntegerMetricSchema,
    daoTermRemovalsDuringStream: nonNegativeIntegerMetricSchema,
  }),
  hostWrite: z.object({
    samples: nonNegativeIntegerMetricSchema,
    totalMs: nonNegativeMetricSchema,
    averageMs: nonNegativeMetricSchema,
  }),
  highlights: z.object({
    historicalTermCount: nonNegativeIntegerMetricSchema,
    streamTermCount: nonNegativeIntegerMetricSchema,
    finalTermCount: nonNegativeIntegerMetricSchema,
  }),
});

type StreamingPerfMetric = z.infer<typeof streamingPerfMetricSchema>;

const streamingPerfEvaluationSchema = z.object({
  metrics: streamingPerfMetricSchema.nullable(),
  error: z.string().nullable(),
});

export type Variant = {
  id: string;
  label: string;
  ref: string;
  source: 'ref' | 'working-tree';
  /** Env var name that may override preferred checkout path. */
  preferredEnv?: string;
};

export type HarnessConfig = {
  historyCount: number;
  chunkSize: number;
  intervalMs: number;
  chars: number;
  fade: boolean;
  settleMs: number;
};

export type Stat = {
  mean: number;
  min: number;
  max: number;
};

export type AggregateMetrics = {
  runs: number;
  streamDurationMs: Stat;
  tokenListenerTotalMs: Stat;
  postWriteCommitTotalMs: Stat;
  framePacingTotalMs: Stat;
  measuredPipelineTotalMs: Stat;
  longTaskTotalMs: Stat;
  longTaskCount: Stat;
  frameP95Ms: Stat;
  frameJankOver32: Stat;
  hostDomWriteTotalMs: Stat;
  mutationsDuringStream: Stat;
  daoTermAddsDuringStream: Stat;
  daoTermRemovalsDuringStream: Stat;
  finalTermCount: Stat;
  streamTermCount: Stat;
};

export type RunResult = {
  variantId: string;
  label: string;
  ref: string;
  resolvedSha: string;
  dirty: boolean;
  widgetBytes: {
    loaderMin: number;
    runtimeMin: number;
  };
  runs: unknown[];
  runErrors: string[];
  aggregate: AggregateMetrics | null;
  error?: string;
};

export type CompareArgs = {
  skipBuild: boolean;
  keepWorktrees: boolean;
  runs: number;
  history: number;
  chunk: number;
  interval: number;
  chars: number;
  fade: boolean;
  settle: number;
};

export const VARIANTS: Variant[] = [
  {
    id: 'origin-main',
    label: 'origin/main',
    ref: 'origin/main',
    source: 'ref',
    preferredEnv: 'DAOYUAN_PERF_ORIGIN_MAIN_ROOT',
  },
  {
    id: 'local-head',
    label: 'local HEAD',
    ref: 'HEAD',
    source: 'ref',
  },
  {
    id: 'local-working-tree',
    label: 'local working tree',
    ref: 'HEAD',
    source: 'working-tree',
  },
];

export type BenchmarkRevisionState = {
  originMainSha: string;
  headSha: string;
  workingTreeDirty: boolean;
};

export type TermWidgetBuildEntries = {
  layout: 'legacy' | 'modular' | 'monorepo';
  loader: string;
  runtime: string;
};

/**
 * Keep only source-distinct variants. A clean working tree is equivalent to
 * HEAD, and HEAD can also equal origin/main. When two sources are identical,
 * retain the cheaper/more meaningful representative: origin baseline first,
 * otherwise the direct working tree rather than a temporary HEAD worktree.
 */
export function resolveBenchmarkVariants(state: BenchmarkRevisionState): Variant[] {
  const origin = VARIANTS.find((variant) => variant.id === 'origin-main')!;
  const head = VARIANTS.find((variant) => variant.id === 'local-head')!;
  const working = VARIANTS.find((variant) => variant.id === 'local-working-tree')!;

  if (state.originMainSha === state.headSha) {
    return state.workingTreeDirty ? [origin, working] : [origin];
  }
  return state.workingTreeDirty ? [origin, head, working] : [origin, working];
}

/**
 * Each benchmark ref owns its source layout. Historical refs may still expose
 * the legacy top-level Widget paths.
 */
export function resolveTermWidgetBuildEntries(
  sourceRoot: string,
  fileExists: (pathname: string) => boolean = fs.existsSync,
): TermWidgetBuildEntries {
  const candidates: readonly TermWidgetBuildEntries[] = [
    {
      layout: 'monorepo',
      loader: path.join(sourceRoot, 'apps/scripts/src/modules/catalog/terms/widget/entrypoint/loader.ts'),
      runtime: path.join(sourceRoot, 'apps/scripts/src/entrypoints/term-widget-runtime.ts'),
    },
    {
      layout: 'modular',
      loader: path.join(sourceRoot, 'src/modules/catalog/terms/widget/entrypoint/loader.ts'),
      runtime: path.join(sourceRoot, 'scripts/catalog/terms/widget-runtime-entrypoint.ts'),
    },
    {
      layout: 'legacy',
      loader: path.join(sourceRoot, 'src/widget/daoyuan-term-widget-loader.ts'),
      runtime: path.join(sourceRoot, 'src/widget/daoyuan-term-widget.ts'),
    },
  ];

  const resolved = candidates.find(({ loader, runtime }) => (
    fileExists(loader) && fileExists(runtime)
  ));
  if (resolved) return resolved;

  throw new Error(
    `Unable to resolve a complete term Widget source layout under ${sourceRoot}.`,
  );
}

export function parsePositiveInt(flag: string, raw: string | undefined, options: {
  min?: number;
  max?: number;
  allowZero?: boolean;
} = {}): number {
  if (raw === undefined || raw === '') {
    throw new Error(`Missing value for ${flag}`);
  }
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || String(n) !== String(Number.parseInt(raw, 10))) {
    // Reject floats / partial parses like "12abc" lightly: still accept "12"
    if (!Number.isFinite(n) || Number.isNaN(n)) {
      throw new Error(`${flag} must be an integer (received ${JSON.stringify(raw)})`);
    }
  }
  if (!/^-?\d+$/.test(raw.trim())) {
    throw new Error(`${flag} must be an integer (received ${JSON.stringify(raw)})`);
  }
  const min = options.min ?? (options.allowZero ? 0 : 1);
  if (n < min) {
    throw new Error(`${flag} must be >= ${min} (received ${n})`);
  }
  if (options.max !== undefined && n > options.max) {
    throw new Error(`${flag} must be <= ${options.max} (received ${n})`);
  }
  return n;
}

export function parseArgs(argv: string[]): CompareArgs {
  let skipBuild = false;
  let keepWorktrees = false;
  let runs = 3;
  let history = 8;
  let chunk = 12;
  let interval = 0;
  let chars = 1800;
  let fade = false;
  let settle = 150;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--skip-build') {
      skipBuild = true;
    } else if (arg === '--keep-worktrees') {
      keepWorktrees = true;
    } else if (arg === '--runs' || arg.startsWith('--runs=')) {
      const raw = arg.includes('=') ? arg.slice('--runs='.length) : argv[++i];
      runs = parsePositiveInt('--runs', raw, { min: 1 });
    } else if (arg === '--history' || arg.startsWith('--history=')) {
      const raw = arg.includes('=') ? arg.slice('--history='.length) : argv[++i];
      history = parsePositiveInt('--history', raw, { allowZero: true, max: 40 });
    } else if (arg === '--chunk' || arg.startsWith('--chunk=')) {
      const raw = arg.includes('=') ? arg.slice('--chunk='.length) : argv[++i];
      chunk = parsePositiveInt('--chunk', raw, { min: 1, max: 200 });
    } else if (arg === '--interval' || arg.startsWith('--interval=')) {
      const raw = arg.includes('=') ? arg.slice('--interval='.length) : argv[++i];
      interval = parsePositiveInt('--interval', raw, { allowZero: true, max: 500 });
    } else if (arg === '--chars' || arg.startsWith('--chars=')) {
      const raw = arg.includes('=') ? arg.slice('--chars='.length) : argv[++i];
      chars = parsePositiveInt('--chars', raw, { min: 200, max: 20_000 });
    } else if (arg === '--fade') {
      fade = true;
    } else if (arg === '--settle' || arg.startsWith('--settle=')) {
      const raw = arg.includes('=') ? arg.slice('--settle='.length) : argv[++i];
      settle = parsePositiveInt('--settle', raw, { allowZero: true, max: 5000 });
    } else if (arg === '--help' || arg === '-h') {
      printHelp();
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return { skipBuild, keepWorktrees, runs, history, chunk, interval, chars, fade, settle };
}

export function printHelp(): void {
  console.log(`Usage:
  pnpm exec tsx scripts/run-streaming-perf-compare.ts [options]

Options:
  --skip-build       Reuse existing builds under scratch/streaming-perf/builds
  --keep-worktrees   Keep temp git worktrees after build (default: remove)
  --runs N           Browser runs per variant (default 3)
  --history N        Historical AI message pairs (default 8)
  --chunk N          Stream chunk size in characters (default 12)
  --interval N       Delay between chunks in ms (default 0)
  --chars N          Target streaming message length (default 1800)
  --fade             Enable text_segment fade-in style DOM rewrites
  --settle N         Post-install / post-stream settle ms (default 150)

Env override for the clean origin/main checkout (must match SHA):
  DAOYUAN_PERF_ORIGIN_MAIN_ROOT
`);
}

/** Safe path containment: file must be root or a real descendant (not prefix sibling). */
export function isPathInsideRoot(root: string, filePath: string): boolean {
  const resolvedRoot = path.resolve(root);
  const resolvedFile = path.resolve(filePath);
  if (resolvedFile === resolvedRoot) {
    return true;
  }
  const relative = path.relative(resolvedRoot, resolvedFile);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

export function stats(values: number[]): Stat {
  const clean = values.filter((v) => Number.isFinite(v));
  if (!clean.length) {
    return { mean: 0, min: 0, max: 0 };
  }
  const sum = clean.reduce((a, b) => a + b, 0);
  return {
    mean: round(sum / clean.length),
    min: round(Math.min(...clean)),
    max: round(Math.max(...clean)),
  };
}

export function aggregateMetrics(runs: unknown[]): AggregateMetrics {
  const decoded = z.array(aggregateMetricSchema).parse(runs);
  const pick = (selector: (metric: z.infer<typeof aggregateMetricSchema>) => number): number[] => (
    decoded.map(selector)
  );

  return {
    runs: decoded.length,
    streamDurationMs: stats(pick((metric) => metric.stream.durationMs)),
    tokenListenerTotalMs: stats(pick((metric) => metric.widgetWork.tokenListenerTotalMs)),
    postWriteCommitTotalMs: stats(pick((metric) => metric.widgetWork.postWriteCommitTotalMs)),
    framePacingTotalMs: stats(pick((metric) => metric.widgetWork.framePacingTotalMs)),
    measuredPipelineTotalMs: stats(pick((metric) => metric.widgetWork.measuredPipelineTotalMs)),
    longTaskTotalMs: stats(pick((metric) => metric.longTasks.totalDurationMs)),
    longTaskCount: stats(pick((metric) => metric.longTasks.count)),
    frameP95Ms: stats(pick((metric) => metric.frames.p95FrameMs)),
    frameJankOver32: stats(pick((metric) => metric.frames.jankOver32ms)),
    hostDomWriteTotalMs: stats(pick((metric) => metric.hostWrite.totalMs)),
    mutationsDuringStream: stats(pick((metric) => metric.mutations.duringStream)),
    daoTermAddsDuringStream: stats(pick((metric) => metric.mutations.daoTermAddsDuringStream)),
    daoTermRemovalsDuringStream: stats(pick((metric) => metric.mutations.daoTermRemovalsDuringStream)),
    finalTermCount: stats(pick((metric) => metric.highlights.finalTermCount)),
    streamTermCount: stats(pick((metric) => metric.highlights.streamTermCount)),
  };
}

export function hasBenchmarkFailures(results: RunResult[], expectedRuns: number): boolean {
  return results.some((result) => (
    Boolean(result.error)
    || !result.aggregate
    || result.runs.length < expectedRuns
    || result.runErrors.length > 0
  ));
}

export function renderReport(payload: {
  generatedAt: string;
  host: { platform: string; arch: string; node: string; cwd: string; esbuildVersion?: string };
  harnessConfig: HarnessConfig;
  results: RunResult[];
}): string {
  const lines: string[] = [];
  lines.push('# Streaming incremental scan — widget perf comparison');
  lines.push('');
  lines.push(`Generated: ${payload.generatedAt}`);
  lines.push('');
  lines.push('## Environment');
  lines.push('');
  lines.push(`- Platform: \`${payload.host.platform}/${payload.host.arch}\``);
  lines.push(`- Node: \`${payload.host.node}\``);
  lines.push(`- Worktree: \`${payload.host.cwd}\``);
  lines.push(`- Browser: Playwright Chromium (headless)`);
  if (payload.host.esbuildVersion) {
    lines.push(`- esbuild: \`${payload.host.esbuildVersion}\` (may be shared via node_modules symlink across refs)`);
  }
  lines.push('');
  lines.push('## Workload');
  lines.push('');
  lines.push('SillyTavern-like harness (`public/scripts/streaming-perf-harness.html`, local/noindex):');
  lines.push('');
  lines.push(`- Historical assistant messages: **${payload.harnessConfig.historyCount}** (plus matching user prompts)`);
  lines.push(`- Streaming message target length: **${payload.harnessConfig.chars}** chars`);
  lines.push(`- Chunk size: **${payload.harnessConfig.chunkSize}** chars`);
  lines.push(`- Chunk interval: **${payload.harnessConfig.intervalMs}** ms`);
  lines.push(`- stream_fade_in segments: **${payload.harnessConfig.fade ? 'on' : 'off'}**`);
  lines.push('- Event order matches ST: `STREAM_TOKEN_RECEIVED` then `.mes_text` rewrite');
  lines.push('- Shared `term-index` across all widget builds');
  lines.push('');
  lines.push('## Builds');
  lines.push('');
  lines.push('| Variant | Ref | SHA | loader.min | runtime.min |');
  lines.push('| --- | --- | --- | ---: | ---: |');
  for (const result of payload.results) {
    const revision = `${result.resolvedSha.slice(0, 12)}${result.dirty ? ' + changes' : ''}`;
    lines.push(
      `| ${result.label} | \`${result.ref}\` | \`${revision}\` | ${result.widgetBytes.loaderMin} B | ${result.widgetBytes.runtimeMin} B |`,
    );
  }
  lines.push('');
  lines.push('## Aggregate results (mean [min–max])');
  lines.push('');
  lines.push(`| Metric | ${payload.results.map((r) => r.label).join(' | ')} |`);
  lines.push(`| --- | ${payload.results.map(() => '---:').join(' | ')} |`);

  const metricRows: Array<[string, (a: AggregateMetrics) => Stat]> = [
    ['Stream duration (ms)', (a) => a.streamDurationMs],
    ['Token listener total (ms)', (a) => a.tokenListenerTotalMs],
    ['Post-write commit total (ms)', (a) => a.postWriteCommitTotalMs],
    ['Frame pacing wait total (ms)', (a) => a.framePacingTotalMs],
    ['Measured pipeline total (ms)', (a) => a.measuredPipelineTotalMs],
    ['Long tasks total (ms)', (a) => a.longTaskTotalMs],
    ['Long task count', (a) => a.longTaskCount],
    ['Frame p95 (ms)', (a) => a.frameP95Ms],
    ['Jank frames >32ms', (a) => a.frameJankOver32],
    ['Host DOM write total (ms)', (a) => a.hostDomWriteTotalMs],
    ['Mutations during stream', (a) => a.mutationsDuringStream],
    ['dao-term additions during stream', (a) => a.daoTermAddsDuringStream],
    ['dao-term removals during stream', (a) => a.daoTermRemovalsDuringStream],
    ['Final dao-term count', (a) => a.finalTermCount],
    ['Stream message dao-term count', (a) => a.streamTermCount],
  ];

  for (const [name, pick] of metricRows) {
    const cells = payload.results.map((result) => {
      if (!result.aggregate) {
        return result.error ? `error: ${result.error}` : 'n/a';
      }
      const s = pick(result.aggregate);
      return `${s.mean} [${s.min}–${s.max}]`;
    });
    lines.push(`| ${name} | ${cells.join(' | ')} |`);
  }
  lines.push('');

  const streamCoverageCounts = payload.results
    .map((result) => result.aggregate?.streamTermCount.mean)
    .filter((value): value is number => value !== undefined);
  if (new Set(streamCoverageCounts).size > 1) {
    lines.push('> **Coverage warning:** variants produced different stream-message term counts. This commonly means a legacy build hit a snapshot/match budget. Treat CPU totals as different workloads and use the counts as correctness evidence, not as interchangeable performance samples.');
    lines.push('');
  }

  lines.push('## How to re-run');
  lines.push('');
  lines.push('```bash');
  lines.push('# from the checkout whose current working tree should be measured');
  lines.push('pnpm install   # if needed');
  lines.push('pnpm build:script -- --allow-baseline-term-summaries   # ensures a term-index exists');
  lines.push('pnpm perf:streaming-compare');
  lines.push('# or:');
  lines.push('pnpm exec tsx scripts/run-streaming-perf-compare.ts --runs 3');
  lines.push('pnpm exec tsx scripts/run-streaming-perf-compare.ts --skip-build --fade --chars 2400');
  lines.push('```');
  lines.push('');
  lines.push('Artifacts:');
  lines.push('');
  lines.push('- `scratch/streaming-perf/builds/<variant>/` — isolated widget builds');
  lines.push('- `scratch/streaming-perf/results.json` — raw metrics');
  lines.push('- `scratch/streaming-perf/REPORT.md` — this report');
  lines.push('');
  lines.push('## How to read the numbers');
  lines.push('');
  lines.push('- **Token listener total** (primary ST metric): time spent inside awaited `STREAM_TOKEN_RECEIVED` listeners only. In real SillyTavern this delays the host DOM write (`eventSource.emit` is awaited). It is **not** total stream CPU and does **not** include post-write MutationObserver / highlight apply work.');
  lines.push('- **Post-write commit total**: one `MessageChannel` task turn after each host rewrite; this drains MutationObserver and widget microtasks without including paint waits. It includes a small task-hop baseline, so compare variants rather than treating it as a profiler trace.');
  lines.push('- **Frame pacing wait total**: deliberate double-`rAF` visual pacing. It is wall time, not widget CPU, and is excluded from measured pipeline total.');
  lines.push('- **Measured pipeline total**: token listener + post-write commit. This is the comparable end-to-end work proxy; it no longer mixes frame waits into the optimization result.');
  lines.push('- **Host DOM write total**: time spent formatting and replacing the simulated SillyTavern message DOM. It is reported separately from widget work and does not inject a synchronous layout read.');
  lines.push('- **dao-term additions/removals**: direct evidence of wrapper churn while the host repeatedly rewrites streaming HTML. Paint-only streaming should keep these near zero until final hydration.');
  lines.push('- **Mutations during stream**: DOM mutation records observed only while `streamMessage` runs (excludes historical install and post-`GENERATION_ENDED` settle).');
  lines.push('- **Final / stream dao-term count**: correctness and workload-coverage signal. A lower count can mean a legacy build hit a snapshot or match budget, so compare CPU totals only after accounting for the coverage difference.');
  lines.push('');
  lines.push('## Caveats');
  lines.push('');
  lines.push('- Numbers are machine-local and sensitive to thermal throttling / background load.');
  lines.push('- Headless Chromium longtask attribution can differ from SillyTavern desktop WebView (longtask entries may be empty in headless).');
  lines.push('- Interval `0` still yields via `requestAnimationFrame` so MutationObserver / paint can run; wall-clock stream duration is therefore rAF-bound.');
  lines.push('- Widget builds may reuse a symlinked `node_modules`/esbuild from the primary worktree for speed; term matching data is shared intentionally.');
  lines.push('');

  const failed = payload.results.filter((r) => r.error || !r.aggregate || r.runErrors.length > 0);
  if (failed.length) {
    lines.push('## Failures');
    lines.push('');
    for (const result of failed) {
      const detail = [
        result.error,
        result.runErrors.length ? `runErrors=${result.runErrors.join(' | ')}` : null,
        !result.aggregate ? 'no aggregate metrics' : null,
      ].filter(Boolean).join('; ');
      lines.push(`- **${result.label}**: ${detail || 'unknown failure'}`);
    }
    lines.push('');
  }

  return `${lines.join('\n')}\n`;
}

export function resolveGitCommonDir(fromRepo: string): string {
  const out = runCapture('git', ['-C', fromRepo, 'rev-parse', '--path-format=absolute', '--git-common-dir']).trim();
  if (!out) {
    throw new Error(`unable to resolve git common dir for ${fromRepo}`);
  }
  return path.resolve(out);
}

function isWorkingTreeClean(repoRoot: string): boolean {
  const status = runCapture('git', ['-C', repoRoot, 'status', '--porcelain']).trim();
  return status.length === 0;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const variants = resolveBenchmarkVariants({
    originMainSha: runCapture('git', ['-C', projectRoot, 'rev-parse', 'origin/main']).trim(),
    headSha: runCapture('git', ['-C', projectRoot, 'rev-parse', 'HEAD']).trim(),
    workingTreeDirty: !isWorkingTreeClean(projectRoot),
  });
  const harnessConfig: HarnessConfig = {
    historyCount: args.history,
    chunkSize: args.chunk,
    intervalMs: args.interval,
    chars: args.chars,
    fade: args.fade,
    settleMs: args.settle,
  };

  fs.mkdirSync(buildsRoot, { recursive: true });
  fs.mkdirSync(serveRoot, { recursive: true });

  const sharedTermIndexSource = resolveSharedTermIndexSource();
  console.log(`[perf] shared term-index: ${sharedTermIndexSource}`);
  console.log(`[perf] variants: ${variants.map((variant) => variant.label).join(', ')}`);

  const createdTempWorktrees: string[] = [];
  let esbuildVersion = 'unknown';

  try {
    if (!args.skipBuild) {
      for (const variant of variants) {
        const { sourceRoot, isTemp } = await resolveSourceRoot(variant);
        if (isTemp) {
          createdTempWorktrees.push(sourceRoot);
        }
        const built = await buildVariant(variant, sourceRoot, sharedTermIndexSource);
        esbuildVersion = built.esbuildVersion;
      }
    } else {
      for (const variant of variants) {
        assertBuildDir(path.join(buildsRoot, variant.id), variant.id);
      }
    }

    prepareServeTree(sharedTermIndexSource);

    const server = await startStaticServer(serveRoot);
    console.log(`[perf] static server http://127.0.0.1:${server.port}`);

    let browser: Browser | undefined;
    const results: RunResult[] = [];

    try {
      browser = await chromium.launch({ headless: true });
      for (const variant of variants) {
        console.log(`[perf] benchmarking ${variant.label}…`);
        results.push(await benchmarkVariant({
          browser,
          serverPort: server.port,
          variant,
          runs: args.runs,
          harnessConfig,
        }));
      }
    } finally {
      await browser?.close();
      await server.close();
    }

    const payload = {
      generatedAt: new Date().toISOString(),
      host: {
        platform: process.platform,
        arch: process.arch,
        node: process.version,
        cwd: projectRoot,
        esbuildVersion,
      },
      harnessConfig,
      results,
    };

    fs.writeFileSync(resultsJsonPath, `${JSON.stringify(payload, null, 2)}\n`);
    fs.writeFileSync(reportMdPath, renderReport(payload));
    console.log(`[perf] wrote ${resultsJsonPath}`);
    console.log(`[perf] wrote ${reportMdPath}`);
    console.log(renderReport(payload));

    if (hasBenchmarkFailures(results, args.runs)) {
      console.error('[perf] one or more benchmark variants failed or incomplete');
      process.exitCode = 1;
    }
  } finally {
    if (!args.keepWorktrees) {
      for (const tempRoot of createdTempWorktrees) {
        cleanupTempWorktree(tempRoot);
      }
    } else if (createdTempWorktrees.length) {
      console.log(`[perf] keeping temp worktrees: ${createdTempWorktrees.join(', ')}`);
    }
  }
}

function resolveSharedTermIndexSource(): string {
  const candidates = [
    path.join(projectRoot, 'public', 'scripts', 'prod', 'latest', 'term-index'),
    // Compatible sibling checkout if present (not hardcoded /private/tmp).
    path.resolve(projectRoot, '..', 'daoyuan', 'public', 'scripts', 'prod', 'latest', 'term-index'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, 'latest.json'))) {
      return candidate;
    }
  }
  throw new Error(
    'No shared term-index found. Run `pnpm build:script` in this worktree (or a sibling checkout) first.',
  );
}

async function buildVariant(
  variant: Variant,
  sourceRoot: string,
  sharedTermIndexSource: string,
): Promise<{ esbuildVersion: string }> {
  const outDir = path.join(buildsRoot, variant.id);
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  const resolvedSha = runCapture('git', ['-C', sourceRoot, 'rev-parse', 'HEAD']).trim();
  const dirty = !isWorkingTreeClean(sourceRoot);
  console.log(`[perf] building ${variant.label} from ${sourceRoot} @ ${resolvedSha.slice(0, 12)}${dirty ? ' + changes' : ''}`);

  ensureNodeModules(sourceRoot);

  const esbuild = await importEsbuild(sourceRoot);
  const esbuildVersion = esbuild.version ?? 'unknown';
  const widgetEntries = resolveTermWidgetBuildEntries(sourceRoot);
  console.log(`[perf] ${variant.label} widget layout: ${widgetEntries.layout}`);
  const entries = [
    {
      entry: widgetEntries.loader,
      outfile: path.join(outDir, 'daoyuan-term-widget.js'),
      minify: false,
    },
    {
      entry: widgetEntries.loader,
      outfile: path.join(outDir, 'daoyuan-term-widget.min.js'),
      minify: true,
    },
    {
      entry: widgetEntries.runtime,
      outfile: path.join(outDir, 'daoyuan-term-widget.runtime.js'),
      minify: false,
    },
    {
      entry: widgetEntries.runtime,
      outfile: path.join(outDir, 'daoyuan-term-widget.runtime.min.js'),
      minify: true,
    },
  ];

  for (const { entry, outfile, minify } of entries) {
    if (!fs.existsSync(entry)) {
      throw new Error(`missing entry ${entry} for ${variant.id}`);
    }
    await esbuild.build({
      entryPoints: [entry],
      outfile,
      absWorkingDir: sourceRoot,
      bundle: true,
      format: 'esm',
      target: 'es2022',
      sourcemap: false,
      minify,
    });
  }

  fs.cpSync(sharedTermIndexSource, path.join(outDir, 'term-index'), { recursive: true });

  fs.writeFileSync(
    path.join(outDir, 'build-meta.json'),
    `${JSON.stringify({
      id: variant.id,
      label: variant.label,
      ref: variant.ref,
      resolvedSha,
      dirty,
      sourceRoot,
      esbuildVersion,
      builtAt: new Date().toISOString(),
    }, null, 2)}\n`,
  );

  return { esbuildVersion };
}

async function resolveSourceRoot(variant: Variant): Promise<{ sourceRoot: string; isTemp: boolean }> {
  if (variant.source === 'working-tree') {
    return { sourceRoot: projectRoot, isTemp: false };
  }
  const wantedSha = runCapture('git', ['-C', projectRoot, 'rev-parse', variant.ref]).trim();

  // Prefer env override, then any clean checkout already at the wanted SHA.
  const preferredCandidates: string[] = [];
  if (variant.preferredEnv && process.env[variant.preferredEnv]) {
    preferredCandidates.push(path.resolve(process.env[variant.preferredEnv]!));
  }
  preferredCandidates.push(projectRoot);
  for (const candidate of preferredCandidates) {
    if (!fs.existsSync(candidate)) {
      continue;
    }
    try {
      const head = runCapture('git', ['-C', candidate, 'rev-parse', 'HEAD']).trim();
      if (head !== wantedSha) {
        console.warn(
          `[perf] preferred ${candidate} is at ${head.slice(0, 12)}, want ${wantedSha.slice(0, 12)}; skipping`,
        );
        continue;
      }
      if (!isWorkingTreeClean(candidate)) {
        console.warn(
          `[perf] preferred ${candidate} matches SHA but is dirty; using detached temp worktree instead`,
        );
        continue;
      }
      return { sourceRoot: candidate, isTemp: false };
    } catch {
      // try next candidate
    }
  }

  // Always detach clean worktree for non-clean / non-matching preferred roots.
  const tempRoot = path.join(scratchRoot, 'worktrees', variant.id);
  fs.mkdirSync(path.dirname(tempRoot), { recursive: true });
  cleanupTempWorktree(tempRoot);

  // Use projectRoot for worktree ops so refs available in this checkout resolve.
  runCapture('git', ['-C', projectRoot, 'worktree', 'add', '--detach', tempRoot, variant.ref]);
  return { sourceRoot: tempRoot, isTemp: true };
}

function cleanupTempWorktree(tempRoot: string): void {
  runCapture('git', ['-C', projectRoot, 'worktree', 'remove', '--force', tempRoot], { allowFail: true });
  // Also try via common dir if projectRoot command fails silently.
  try {
    const common = resolveGitCommonDir(projectRoot);
    const mainCheckout = path.dirname(common.endsWith('.git') ? common : common);
    runCapture('git', ['-C', mainCheckout, 'worktree', 'remove', '--force', tempRoot], { allowFail: true });
  } catch {
    // ignore
  }
  fs.rmSync(tempRoot, { recursive: true, force: true });
}

function ensureNodeModules(sourceRoot: string): void {
  if (fs.existsSync(path.join(sourceRoot, 'node_modules', 'esbuild'))) {
    return;
  }
  const primaryModules = path.join(projectRoot, 'node_modules');
  if (fs.existsSync(path.join(primaryModules, 'esbuild')) && sourceRoot !== projectRoot) {
    const dest = path.join(sourceRoot, 'node_modules');
    if (!fs.existsSync(dest)) {
      fs.symlinkSync(primaryModules, dest, 'dir');
      console.log(`[perf] symlinked node_modules -> ${primaryModules} (shared esbuild; see REPORT caveats)`);
      return;
    }
  }

  console.log(`[perf] pnpm install in ${sourceRoot}`);
  runCapture('pnpm', ['install', '--frozen-lockfile'], { cwd: sourceRoot, timeoutMs: 300_000 });
}

async function importEsbuild(sourceRoot: string): Promise<typeof import('esbuild')> {
  const candidates = [
    path.join(sourceRoot, 'node_modules', 'esbuild', 'lib', 'main.js'),
    path.join(projectRoot, 'node_modules', 'esbuild', 'lib', 'main.js'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return import(candidate) as Promise<typeof import('esbuild')>;
    }
  }
  return import('esbuild');
}

function assertBuildDir(outDir: string, id: string): void {
  const required = [
    'daoyuan-term-widget.min.js',
    'daoyuan-term-widget.runtime.min.js',
    'term-index/latest.json',
  ];
  for (const rel of required) {
    if (!fs.existsSync(path.join(outDir, rel))) {
      throw new Error(`missing build artifact for ${id}: ${rel}`);
    }
  }
}

function prepareServeTree(sharedTermIndexSource: string): void {
  fs.rmSync(serveRoot, { recursive: true, force: true });
  fs.mkdirSync(serveRoot, { recursive: true });

  fs.copyFileSync(
    path.join(projectRoot, 'public', 'scripts', 'streaming-perf-harness.html'),
    path.join(serveRoot, 'streaming-perf-harness.html'),
  );

  fs.cpSync(buildsRoot, path.join(serveRoot, 'builds'), { recursive: true });
  fs.cpSync(sharedTermIndexSource, path.join(serveRoot, 'term-index'), { recursive: true });
}

export async function startStaticServer(root: string): Promise<{ port: number; close: () => Promise<void> }> {
  const resolvedRoot = path.resolve(root);
  const server = http.createServer((req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      let pathname = decodeURIComponent(url.pathname);
      if (pathname.endsWith('/')) {
        pathname = `${pathname}index.html`;
      }
      const filePath = path.resolve(path.join(resolvedRoot, pathname));
      if (!isPathInsideRoot(resolvedRoot, filePath)) {
        res.writeHead(403).end('forbidden');
        return;
      }
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404).end('not found');
        return;
      }
      const ext = path.extname(filePath);
      res.writeHead(200, {
        'content-type': contentType(ext),
        'cache-control': 'no-store',
      });
      fs.createReadStream(filePath).pipe(res);
    } catch (error) {
      res.writeHead(500).end(error instanceof Error ? error.message : String(error));
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.listen(0, '127.0.0.1', resolve).once('error', reject);
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('failed to bind static server');
  }

  return {
    port: address.port,
    close: () => new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    }),
  };
}

function contentType(ext: string): string {
  switch (ext) {
    case '.html':
      return 'text/html; charset=utf-8';
    case '.js':
      return 'text/javascript; charset=utf-8';
    case '.json':
      return 'application/json; charset=utf-8';
    case '.css':
      return 'text/css; charset=utf-8';
    default:
      return 'application/octet-stream';
  }
}

async function benchmarkVariant(options: {
  browser: Browser;
  serverPort: number;
  variant: Variant;
  runs: number;
  harnessConfig: HarnessConfig;
}): Promise<RunResult> {
  const { browser, serverPort, variant, runs, harnessConfig } = options;
  const outDir = path.join(buildsRoot, variant.id);
  const metaPath = path.join(outDir, 'build-meta.json');
  const meta = fs.existsSync(metaPath)
    ? buildMetaSchema.parse(JSON.parse(fs.readFileSync(metaPath, 'utf8')) as unknown)
    : {};
  const resolvedSha = meta.resolvedSha
    ?? runCapture('git', ['-C', projectRoot, 'rev-parse', variant.ref]).trim();

  const widgetUrl = `/builds/${variant.id}/daoyuan-term-widget.min.js`;
  const runMetrics: StreamingPerfMetric[] = [];
  const runErrors: string[] = [];

  for (let i = 0; i < runs; i += 1) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    try {
      const qs = new URLSearchParams({
        widget: widgetUrl,
        label: variant.id,
        history: String(harnessConfig.historyCount),
        chunk: String(harnessConfig.chunkSize),
        interval: String(harnessConfig.intervalMs),
        chars: String(harnessConfig.chars),
        settle: String(harnessConfig.settleMs),
        ...(harnessConfig.fade ? { fade: '1' } : {}),
      });
      await page.goto(`http://127.0.0.1:${serverPort}/streaming-perf-harness.html?${qs}`, {
        waitUntil: 'domcontentloaded',
        timeout: 120_000,
      });
      await page.waitForFunction(() => {
        const api = (window as unknown as { __daoyuanStreamingPerf__?: { done?: boolean; error?: string | null } })
          .__daoyuanStreamingPerf__;
        return Boolean(api?.done);
      }, { timeout: 180_000 });

      const payload = streamingPerfEvaluationSchema.parse(await page.evaluate(() => {
        const api = (window as unknown as {
          __daoyuanStreamingPerf__?: { metrics?: unknown; error?: string | null };
        }).__daoyuanStreamingPerf__;
        return {
          metrics: api?.metrics ?? null,
          error: api?.error ?? null,
        };
      }));

      if (payload.error) {
        throw new Error(payload.error);
      }
      if (!payload.metrics) {
        throw new Error('empty metrics object');
      }
      runMetrics.push(payload.metrics);
      const metrics = payload.metrics;
      console.log(
        `  run ${i + 1}/${runs}: tokenListener=${metrics.widgetWork?.tokenListenerTotalMs}ms pipeline=${metrics.widgetWork?.measuredPipelineTotalMs}ms mutStream=${metrics.mutations?.duringStream} mutHist=${metrics.mutations?.historicalInstall} terms=${metrics.highlights?.finalTermCount}`,
      );
    } catch (runError) {
      const message = runError instanceof Error ? runError.message : String(runError);
      runErrors.push(`run ${i + 1}: ${message}`);
      console.error(`  run ${i + 1}/${runs} failed: ${message}`);
    } finally {
      await context.close();
    }
  }

  const loaderMin = path.join(outDir, 'daoyuan-term-widget.min.js');
  const runtimeMin = path.join(outDir, 'daoyuan-term-widget.runtime.min.js');

  const error = runErrors.length
    ? (runMetrics.length < runs
      ? `incomplete: ${runMetrics.length}/${runs} succeeded; ${runErrors.join(' | ')}`
      : runErrors.join(' | '))
    : undefined;

  return {
    variantId: variant.id,
    label: variant.label,
    ref: variant.ref,
    resolvedSha,
    dirty: meta.dirty === true,
    widgetBytes: {
      loaderMin: fs.statSync(loaderMin).size,
      runtimeMin: fs.statSync(runtimeMin).size,
    },
    runs: runMetrics,
    runErrors,
    aggregate: runMetrics.length ? aggregateMetrics(runMetrics) : null,
    error,
  };
}

function runCapture(
  command: string,
  args: string[],
  options: { cwd?: string; timeoutMs?: number; allowFail?: boolean } = {},
): string {
  const result = spawnSync(command, args, {
    cwd: options.cwd,
    encoding: 'utf8',
    timeout: options.timeoutMs,
    maxBuffer: 20 * 1024 * 1024,
    env: process.env,
  });
  if (result.status !== 0 && !options.allowFail) {
    throw new Error(
      `${command} ${args.join(' ')} failed (status ${result.status}): ${result.stderr || result.stdout}`,
    );
  }
  return result.stdout ?? '';
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
