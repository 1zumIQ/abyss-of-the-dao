import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ScriptReviewScriptSource } from '@daoyuan/script-review/server/persistence';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

import {
  SCRIPT_REVIEW_TOOLS,
  scriptReviewRunnerOutputCodec,
  type ScriptReviewRunnerJob,
  type ScriptReviewRunnerOutput,
  type ScriptReviewRunnerSpan,
  type ScriptReviewSandboxResult,
  type ScriptReviewScanResult,
} from './sandbox';
import type { ScriptReviewStageInput } from './stages';
import { createScriptReviewToolStages } from './tool-stages';

const scriptA = 'entry_019b1022-8a8e-7a86-96e8-3d458ac32001';
const scriptB = 'entry_019b1022-8a8e-7a86-96e8-3d458ac32002';
const input: ScriptReviewStageInput = {
  attemptId: '019b1022-8a8e-7a86-96e8-3d458ac32101',
  submissionId: '019b1022-8a8e-7a86-96e8-3d458ac32102',
  snapshotHash: 'b'.repeat(64),
  scriptEntryIds: [scriptA, scriptB],
};
const scripts: readonly ScriptReviewScriptSource[] = [
  { entryId: scriptA, content: 'eval(input);' },
  { entryId: scriptB, content: 'render();' },
];

type Scan = ScriptReviewScanResult;
const [jsXRay, webcrack] = SCRIPT_REVIEW_TOOLS;

function exited(output: ScriptReviewRunnerOutput): ScriptReviewSandboxResult {
  return { kind: 'exited', exitCode: 0, stdout: scriptReviewRunnerOutputCodec.encodeJson(output) };
}

function scan(warnings: Scan['warnings'] = [], indicators: Scan['indicators'] = []): Scan {
  return { ok: true, operation: 'scan', version: jsXRay.version, warnings, indicators };
}

function span(line: number, startColumn: number, endColumn: number): ScriptReviewRunnerSpan {
  return { start: { line, column: startColumn }, end: { line, column: endColumn } };
}

const evalWarning: Scan['warnings'][number] = {
  kind: 'unsafe-stmt',
  value: 'eval',
  severity: 'Warning',
  spans: [span(1, 0, 11)],
};

function harness(options: Readonly<{
  run?: (job: ScriptReviewRunnerJob, timeoutMs: number) => Promise<ScriptReviewSandboxResult>;
  read?: () => Promise<unknown>;
  now?: () => number;
}> = {}) {
  const views = new Map<string, string>();
  const sandbox = {
    run: vi.fn(options.run ?? (async (job: ScriptReviewRunnerJob) => exited(job.operation === 'scan'
      ? scan()
      : { ok: true, operation: 'deobfuscate', version: webcrack.version, code: null, modules: [] }))),
    release: vi.fn(async () => undefined),
  };
  const derivedViews = {
    clear: vi.fn(async () => views.clear()),
    write: vi.fn(async (view: { entryId: string; derivedViewId: string }, code: string) => {
      views.set(`${view.entryId}/${view.derivedViewId}`, code);
    }),
    read: vi.fn(async (view: { entryId: string; derivedViewId: string }) => (
      views.get(`${view.entryId}/${view.derivedViewId}`) ?? null
    )),
  };
  const openSandbox = vi.fn(() => sandbox);
  const stages = createScriptReviewToolStages<string>({
    persistence: {
      readSubmissionReviewSubject: vi.fn(async () => {
        const read = (options.read ? await options.read() : { ok: true, value: scripts }) as { ok: boolean; value: unknown };
        const subject = { ok: true, value: { summary: '', readme: null, scripts: read.value } };
        return (read.ok ? { ok: true, value: async () => subject } : read) as never;
      }),
    },
    runTransaction: (operation) => operation('transaction'),
    openSandbox,
    derivedViews,
    ...(options.now === undefined ? {} : { now: options.now }),
  });
  return { stages, sandbox, openSandbox, derivedViews, views };
}

const reported = vi.fn();
beforeEach(() => {
  reported.mockReset();
  installWorkshopFailureReporter(reported);
});

describe('Script Review tool stages', () => {
  it('scans every script in one released container per stage run', async () => {
    const { stages, sandbox, openSandbox } = harness({
      run: async (job) => exited(job.code === 'eval(input);' ? scan([evalWarning]) : scan()),
    });

    await expect(stages.originalScan(input)).resolves.toMatchObject({
      outcome: 'succeeded',
      output: { comments: [{ entryId: scriptA, title: 'Dynamic code evaluation', riskLevel: 'medium' }] },
    });
    expect(openSandbox).toHaveBeenCalledExactlyOnceWith(input, 'original_scan');
    expect(sandbox.run.mock.calls.map(([job, timeoutMs]) => [job, timeoutMs])).toEqual([
      [{ operation: 'scan', code: 'eval(input);' }, 120_000],
      [{ operation: 'scan', code: 'render();' }, 120_000],
    ]);
    expect(sandbox.release).toHaveBeenCalledOnce();
  });

  it.each([
    ['unavailable', async () => ({ ok: false, code: 'snapshot_mismatch' })],
    ['mismatched', async () => ({ ok: true, value: [scripts[0]] })],
  ])('reports %s source as a final failure without a Sandbox', async (_case, read) => {
    const { stages, openSandbox } = harness({ read });
    await expect(stages.originalScan(input)).resolves.toEqual({
      outcome: 'failed',
      failure: {
        code: 'SCRIPT_REVIEW_SOURCE_UNAVAILABLE',
        retryable: false,
        safeMessage: 'The submitted script source could not be verified',
      },
    });
    expect(openSandbox).not.toHaveBeenCalled();
  });

  it.each([
    ['replacement_original_unavailable', 'SCRIPT_REVIEW_REPLACEMENT_ORIGINAL_UNAVAILABLE', true],
    ['replacement_patch_invalid', 'SCRIPT_REVIEW_REPLACEMENT_PATCH_INVALID', false],
  ] as const)('fails closed with the replacement reason %s without a Sandbox', async (code, failureCode, retryable) => {
    const { stages, openSandbox } = harness({ read: async () => ({ ok: false, code }) });
    await expect(stages.originalScan(input)).resolves.toMatchObject({
      outcome: 'failed',
      failure: { code: failureCode, retryable },
    });
    expect(openSandbox).not.toHaveBeenCalled();
  });

  it.each([
    ['unavailable Sandbox', { kind: 'unavailable' }, 'SCRIPT_REVIEW_SANDBOX_UNAVAILABLE', true, null],
    ['timeout', { kind: 'timed_out' }, 'SCRIPT_REVIEW_JS_X_RAY_TIMEOUT', false, null],
    ['crashed runner', { kind: 'exited', exitCode: 137, stdout: '' }, 'SCRIPT_REVIEW_JS_X_RAY_FAILED', false, { reason: 'exited', exitCode: 137 }],
    ['unreadable source', exited({ ok: false, reason: 'parse_failed' }), 'SCRIPT_REVIEW_JS_X_RAY_PARSE_FAILED', false, null],
    ['tool error', exited({ ok: false, reason: 'tool_failed' }), 'SCRIPT_REVIEW_JS_X_RAY_FAILED', false, { reason: 'tool_failed' }],
    ['unexpected tool version', exited({ ...scan(), version: `${jsXRay.version}-other` }), 'SCRIPT_REVIEW_TOOL_VERSION_MISMATCH', true, { reason: 'version_mismatch' }],
  ] as const)('reports a %s as incomplete analysis, never as no findings', async (_case, result, code, retryable, incident) => {
    const { stages, sandbox } = harness({ run: async () => result as ScriptReviewSandboxResult });

    await expect(stages.originalScan(input)).resolves.toMatchObject({
      outcome: 'failed',
      failure: { code, retryable },
    });
    // The report states what the script or the runtime did; only a broken tool or image is an incident.
    expect(reported.mock.calls.map(([error]) => error)).toEqual(incident === null ? [] : [expect.objectContaining({ stage: 'scan', ...incident })]);
    // The first script's failure fails the stage; the container is still released.
    expect(sandbox.run).toHaveBeenCalledOnce();
    expect(sandbox.release).toHaveBeenCalledOnce();
  });

  it('names the script a tool failed on', async () => {
    const { stages } = harness({ run: async () => exited({ ok: false, reason: 'parse_failed' }) });

    await expect(stages.originalScan(input)).resolves.toMatchObject({
      failure: { safeMessage: `JS-X-Ray could not parse the original source of script ${scriptA}` },
    });
  });

  it.each([
    ['an unreadable result', '{"ok":true}', 'output_malformed'],
    ['a result of another protocol version', '{"schemaVersion":2,"data":{"ok":false,"reason":"tool_failed"}}', 'output_malformed'],
    ['a runner that rejected the job', '{"schemaVersion":1,"data":{"ok":false,"reason":"job_rejected"}}', 'job_rejected'],
  ])('throws %s so the core retries, still releasing the container', async (_case, stdout, reason) => {
    const { stages, sandbox } = harness({ run: async () => ({ kind: 'exited', exitCode: 0, stdout }) });

    await expect(stages.originalScan(input)).rejects.toMatchObject({ stage: 'scan', reason });
    // The core reports a stage that throws.
    expect(reported).not.toHaveBeenCalled();
    expect(sandbox.release).toHaveBeenCalledOnce();
  });

  /** Each job takes `minutes` of the stage run's clock. */
  function clockedHarness(minutes: number) {
    let clock = 0;
    return harness({
      now: () => clock,
      run: async () => {
        clock += minutes * 60_000;
        return exited(scan());
      },
    });
  }

  it('gives each job at most the time left in its stage run', async () => {
    const { stages, sandbox } = clockedHarness(11);

    await expect(stages.originalScan(input)).resolves.toMatchObject({ outcome: 'succeeded' });
    expect(sandbox.run.mock.calls.map(([, timeoutMs]) => timeoutMs)).toEqual([120_000, 60_000]);
  });

  it('ends the stage as a visible timeout before the core step times out', async () => {
    const { stages, sandbox } = clockedHarness(12);

    await expect(stages.originalScan(input)).resolves.toMatchObject({
      outcome: 'failed',
      failure: { code: 'SCRIPT_REVIEW_SANDBOX_STAGE_TIMEOUT', retryable: false },
    });
    expect(sandbox.run).toHaveBeenCalledOnce();
    expect(sandbox.release).toHaveBeenCalledOnce();
  });

  it('rejects oversized UTF-8 scanner stdout before attempting to decode it', async () => {
    // Fewer than 1 Mi UTF-16 units but over 1 MiB on the wire. Decoding this would throw.
    const stdout = '道'.repeat(350_000);
    const { stages } = harness({ run: async () => ({ kind: 'exited', exitCode: 0, stdout }) });

    await expect(stages.originalScan(input)).resolves.toMatchObject({
      outcome: 'failed',
      failure: { code: 'SCRIPT_REVIEW_JS_X_RAY_OUTPUT_TOO_LARGE', retryable: false },
    });
  });

  it('fails a scan whose findings alone exceed the report comment limit', async () => {
    const warnings = Array.from({ length: 201 }, (_, index) => ({ ...evalWarning, value: `eval${index}` }));
    const { stages, sandbox } = harness({ run: async () => exited(scan(warnings)) });

    await expect(stages.originalScan(input)).resolves.toMatchObject({
      outcome: 'failed',
      failure: { code: 'SCRIPT_REVIEW_ORIGINAL_SCAN_TOO_MANY_FINDINGS', retryable: false },
    });
    expect(sandbox.run).toHaveBeenCalledOnce();
  });

  describe('deobfuscation', () => {
    const deobfuscated = (code: string | null, modules: string[] = []): ScriptReviewSandboxResult => exited({
      ok: true,
      operation: 'deobfuscate',
      version: webcrack.version,
      code,
      modules,
    });

    it('stores useful webcrack output as derived views and returns only their IDs', async () => {
      const { stages, derivedViews, views } = harness({
        run: async (job) => job.code === 'eval(input);' ? deobfuscated('eval(input)', ['a()', 'b()']) : deobfuscated(null),
      });

      await expect(stages.deobfuscate(input)).resolves.toEqual({
        outcome: 'succeeded',
        output: {
          derivedViews: [
            { entryId: scriptA, derivedViewId: 'webcrack' },
            { entryId: scriptA, derivedViewId: 'webcrack.module-1' },
            { entryId: scriptA, derivedViewId: 'webcrack.module-2' },
          ],
        },
      });
      expect(derivedViews.clear).toHaveBeenCalledOnce();
      expect([...views]).toEqual([
        [`${scriptA}/webcrack`, 'eval(input)'],
        [`${scriptA}/webcrack.module-1`, 'a()'],
        [`${scriptA}/webcrack.module-2`, 'b()'],
      ]);
    });

    it('is not applicable when webcrack changes no script', async () => {
      const { stages } = harness({ run: async () => deobfuscated(null) });

      await expect(stages.deobfuscate(input)).resolves.toEqual({
        outcome: 'not_applicable',
        detail: 'webcrack output has the same syntax as the original source',
      });
    });

    it('keeps no partial views when any script fails', async () => {
      const { stages, sandbox, views } = harness({
        run: async (job) => job.code === 'eval(input);'
          ? deobfuscated('eval(input)')
          : exited({ ok: false, reason: 'output_too_large' }),
      });

      await expect(stages.deobfuscate(input)).resolves.toMatchObject({
        outcome: 'failed',
        failure: { code: 'SCRIPT_REVIEW_WEBCRACK_OUTPUT_TOO_LARGE', retryable: false },
      });
      expect(views.size).toBe(0);
      expect(sandbox.release).toHaveBeenCalledOnce();
    });

    it('keeps no partial views when a later job throws', async () => {
      const transport = new Error('Durable Object reset');
      const { stages, sandbox, views } = harness({
        run: async (job) => {
          if (job.code === 'eval(input);') return deobfuscated('eval(input)');
          throw transport;
        },
      });

      await expect(stages.deobfuscate(input)).rejects.toBe(transport);
      expect(views.size).toBe(0);
      expect(sandbox.release).toHaveBeenCalledOnce();
    });

    it('refuses more unpacked modules than it covers', async () => {
      const { stages, views } = harness({
        run: async () => deobfuscated('bundle()', Array.from({ length: 64 }, (_, index) => `m${index}()`)),
      });

      await expect(stages.deobfuscate(input)).resolves.toMatchObject({
        failure: { code: 'SCRIPT_REVIEW_WEBCRACK_TOO_MANY_VIEWS' },
      });
      expect(views.size).toBe(0);
    });
  });

  describe('derived scan', () => {
    const views = [
      { entryId: scriptA, derivedViewId: 'webcrack' },
      { entryId: scriptA, derivedViewId: 'webcrack.module-1' },
    ];
    const fetchIndicator: Scan['indicators'][number] = {
      kind: 'url',
      value: 'https://example.top/a',
      spans: [span(1, 6, 29)],
    };
    // The original script carries the eval warning; both views add the URL indicator.
    const run = async (job: ScriptReviewRunnerJob) => exited(job.code === 'eval(input);'
      ? scan([evalWarning])
      : scan([evalWarning], [fetchIndicator]));

    /** A harness whose review workspace holds both webcrack views of the first script. */
    async function withViews() {
      const tools = harness({ run });
      await tools.derivedViews.write(views[0]!, 'fetch("https://example.top/a"); eval(input);');
      await tools.derivedViews.write(views[1]!, 'fetch("https://example.top/a");');
      return tools;
    }

    it('reports only findings the original view lacks, once per script', async () => {
      const { stages, sandbox } = await withViews();

      const result = await stages.derivedScan({ ...input, derivedViews: views });
      expect(result).toMatchObject({
        outcome: 'succeeded',
        output: {
          comments: [{
            title: 'Network address',
            view: { kind: 'derived', derivedViewId: 'webcrack' },
            location: { startLine: 1, startColumn: 7, endLine: 1, endColumn: 30 },
            snippet: '"https://example.top/a"',
            explanation: expect.stringContaining('Only the webcrack output shows it.'),
          }],
        },
      });
      // The original is rescanned as the baseline; scripts without views are not.
      expect(sandbox.run.mock.calls.map(([job]) => job.code)).toEqual([
        'eval(input);',
        'fetch("https://example.top/a"); eval(input);',
        'fetch("https://example.top/a");',
      ]);
    });

    it('reuses a succeeded original scan as the baseline instead of rescanning the original', async () => {
      const original = harness({ run });
      const scanned = await original.stages.originalScan(input);
      if (scanned.outcome !== 'succeeded') throw new Error('Expected the original scan to succeed');
      expect(Object.keys(scanned.output.findingKeys ?? {}).sort()).toEqual([scriptA, scriptB].sort());

      const derived = await withViews();
      const reused = await derived.stages.derivedScan({
        ...input,
        derivedViews: views,
        ...(scanned.output.findingKeys === undefined ? {} : { originalFindingKeys: scanned.output.findingKeys }),
      });
      // The same comments as with a rescanned baseline, from the derived views' jobs alone.
      expect(reused).toMatchObject({
        outcome: 'succeeded',
        output: { comments: [{ title: 'Network address', view: { kind: 'derived', derivedViewId: 'webcrack' } }] },
      });
      expect(derived.sandbox.run.mock.calls.map(([job]) => job.code)).toEqual([
        'fetch("https://example.top/a"); eval(input);',
        'fetch("https://example.top/a");',
      ]);
    });

    it('scans the original itself when the baseline lacks a script, never assuming it clean', async () => {
      const { stages, sandbox } = await withViews();

      const result = await stages.derivedScan({ ...input, derivedViews: views, originalFindingKeys: { [scriptB]: [] } });
      expect(result).toMatchObject({ outcome: 'succeeded', output: { comments: [{ title: 'Network address' }] } });
      expect(sandbox.run.mock.calls.map(([job]) => job.code)).toEqual([
        'eval(input);',
        'fetch("https://example.top/a"); eval(input);',
        'fetch("https://example.top/a");',
      ]);
    });

    it('allows 200 new findings across views and stops at the next distinct finding', async () => {
      const warnings = Array.from({ length: 200 }, (_, index) => ({ ...evalWarning, value: String(index) }));
      const { stages, derivedViews } = harness({
        run: async job => exited(scan(job.code === 'first' ? warnings : [warnings[0]!, evalWarning])),
      });
      await derivedViews.write(views[0]!, 'first');
      await derivedViews.write(views[1]!, 'second');
      const scanInput = { ...input, originalFindingKeys: { [scriptA]: [] } };
      const atLimit = await stages.derivedScan({ ...scanInput, derivedViews: [views[0]!] });
      expect(atLimit.outcome === 'succeeded' && atLimit.output.comments.length).toBe(200);
      // The final view is missing. Reaching it would mask the report-limit failure.
      await expect(stages.derivedScan({ ...scanInput, derivedViews: [...views, { entryId: scriptA, derivedViewId: 'missing' }] }))
        .resolves.toMatchObject({ outcome: 'failed', failure: { code: 'SCRIPT_REVIEW_DERIVED_SCAN_TOO_MANY_FINDINGS' } });
    });

    it('reports a derived view missing from the review workspace as a retryable failure', async () => {
      const { stages } = harness();

      await expect(stages.derivedScan({ ...input, derivedViews: views })).resolves.toMatchObject({
        outcome: 'failed',
        failure: { code: 'SCRIPT_REVIEW_DERIVED_VIEW_MISSING', retryable: true },
      });
    });
  });
});
