import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import type { ScriptReviewToolStage } from '@daoyuan/script-review/domain/attempt';
import {
  scriptReviewAgentRouting,
  type ScriptReviewComment,
  type ScriptReviewReportDataV1,
} from '@daoyuan/script-review/domain/report';
import type {
  ScriptReviewAttempt,
  ScriptReviewAttemptPersistence,
  SettleScriptReviewAttemptRecord,
} from '@daoyuan/script-review/server/persistence';

import { createScriptReviewAnalysis, type ScriptReviewWorkflowStep } from './analysis';
import {
  createUnconfiguredScriptReviewStages,
  type ScriptReviewAgentConfiguration,
  type ScriptReviewStageInput,
  type ScriptReviewStages,
} from './stages';

const mocks = vi.hoisted(() => ({
  write: vi.fn(),
  discard: vi.fn(),
  report: vi.fn(),
  spans: [] as { name: string; attributes: unknown }[],
}));

vi.mock(import('@daoyuan/script-review/server/report-storage'), async (importOriginal) => ({
  ...await importOriginal(),
  writeScriptReviewReport: mocks.write,
  deleteScriptReviewReport: mocks.discard,
}));

vi.mock('@daoyuan/monitoring/tracing', () => ({
  traceOperation: (name: string, operation: () => Promise<unknown>, attributes: unknown) => {
    mocks.spans.push({ name, attributes });
    return operation();
  },
}));

vi.mock('@daoyuan/workshop-observability/server/reporter', () => ({
  reportWorkshopFailure: mocks.report,
}));

const attemptId = '019b1022-8a8e-7a86-96e8-3d458ac32101';
const submissionId = '019b1022-8a8e-7a86-96e8-3d458ac32102';
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac32103';
const scriptA = 'entry_019b1022-8a8e-7a86-96e8-3d458ac32001';
const scriptB = 'entry_019b1022-8a8e-7a86-96e8-3d458ac32002';
const workflowRunId = 'script-review-run';
const payload = { schemaVersion: 1, data: { attemptId } };
const descriptor = Object.freeze({
  pathname: `packages/${packageRecordId}/submissions/${submissionId}/script-review/${attemptId}/report.json`,
  sha256: 'c'.repeat(64),
  byteLength: 512,
  etag: '"report"',
});
const derivedView = { kind: 'derived', derivedViewId: 'webcrack.main' } as const;
// The core derives the Agent model identity from the snapshotted settings.
const agentModelId = 'ai-gateway:gateway/openai/gpt-5.5@default';
const agentReferences = [
  { name: 'tavern-helper', revision: 'e71c990607f6c92127151b1f8dad6c79fa03966e' },
  { name: 'project-documents', revision: 'd'.repeat(64) },
] as const;
const agentSettings = {
  provider: { id: 'gateway', access: 'ai-gateway', baseUrl: null, apiKeySecret: null, gateway: null },
  model: 'openai/gpt-5.5',
  effort: null,
  maxSteps: 120,
  promptTimeoutMinutes: 10,
  sdkRevision: 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8',
} as const;
const configuredAgent: ScriptReviewAgentConfiguration = {
  kind: 'configured',
  settings: agentSettings,
  references: agentReferences,
};

function comment(source: ScriptReviewComment['source'], view: ScriptReviewComment['view']): ScriptReviewComment {
  return {
    title: `${source} ${view.kind} finding`,
    riskLevel: 'medium',
    entryId: scriptA,
    view,
    location: { startLine: 1, startColumn: 1, endLine: 1, endColumn: 12 },
    snippet: 'fetch(url)',
    explanation: 'Sends a request to an author-configured address.',
    source,
    evidence: 'demonstrated',
  };
}

/** Every stage succeeds; the classifier reports the given strongest risk for each script. */
function succeedingStages(risk = 0): ScriptReviewStages {
  return {
    originalScan: vi.fn(async () => ({
      outcome: 'succeeded' as const,
      output: { comments: [comment('js-x-ray', { kind: 'original' })] },
    })),
    deobfuscate: vi.fn(async () => ({
      outcome: 'succeeded' as const,
      output: { derivedViews: [{ entryId: scriptA, derivedViewId: 'webcrack.main' }] },
    })),
    derivedScan: vi.fn(async () => ({
      outcome: 'succeeded' as const,
      output: { comments: [comment('js-x-ray', derivedView)] },
    })),
    classify: vi.fn(async ({ scriptEntryIds }: ScriptReviewStageInput) => ({
      outcome: 'succeeded' as const,
      output: {
        questionSetId: 'script-review-risk-v1',
        scripts: scriptEntryIds.map((entryId) => ({
          entryId,
          risks: [{ questionId: 'remote_code', probability: risk }],
        })),
      },
    })),
    configureAgent: vi.fn(async () => configuredAgent),
    reviewWithAgent: vi.fn(async () => ({
      outcome: 'succeeded' as const,
      output: {
        overallReview: 'The script reads chat variables and posts them to the configured server.',
        comments: [comment('agent', derivedView)],
      },
    })),
  };
}

function harness(options: Readonly<{
  stages?: Partial<ScriptReviewStages>;
  scripts?: readonly string[];
  threshold?: number;
  bypassed?: readonly ScriptReviewToolStage[];
  releaseAgent?: () => Promise<void>;
  /** Step outputs a replayed run reads back instead of running the step, by step name. */
  recorded?: Readonly<Record<string, unknown>>;
}> = {}) {
  const attempt: ScriptReviewAttempt = {
    attemptId,
    submissionId,
    packageRecordId,
    snapshotHash: 'b'.repeat(64),
    // An administrator's retry records the tool stages it bypasses.
    ...(options.bypassed === undefined
      ? { reason: 'initial', initiatedByProfileId: null, bypassedToolStages: [] }
      : { reason: 'retry', initiatedByProfileId: '019b1022-8a8e-7a86-96e8-3d458ac32104', bypassedToolStages: options.bypassed }),
    status: 'running',
    reviewConfigurationId: 'script-review-v1',
    agentBypassThreshold: options.threshold ?? 1,
    report: null,
    failure: null,
    createdAt: '2026-10-29T00:00:00.000Z',
    startedAt: '2026-10-29T00:00:01.000Z',
    settledAt: null,
  };
  const persistence = {
    readSubmissionScriptEntryIds: vi.fn(async () => ({ ok: true as const, value: options.scripts ?? [scriptA, scriptB] })),
    readSubmissionScriptNames: vi.fn(),
    readSubmissionScripts: vi.fn(),
    readSubmissionReviewSubject: vi.fn(),
    admitInitialAttempt: vi.fn(),
    admitRetryAttempt: vi.fn(),
    startAttempt: vi.fn(async () => ({ ok: true as const, value: attempt })),
    settleAttempt: vi.fn(async (_transaction: string, record: SettleScriptReviewAttemptRecord) => ({
      ok: true as const,
      value: { ...attempt, status: record.status },
    })),
    readAttempt: vi.fn(),
    listSubmissionAttempts: vi.fn(),
  } satisfies ScriptReviewAttemptPersistence<string>;
  const stages = { ...createUnconfiguredScriptReviewStages(), ...options.stages };
  const steps: string[] = [];
  const step: ScriptReviewWorkflowStep = {
    async do(name, policy, callback) {
      steps.push(name);
      if (options.recorded !== undefined && Object.hasOwn(options.recorded, name)) return options.recorded[name] as never;
      for (let tries = 1; ; tries += 1) {
        try {
          return await callback();
        } catch (error) {
          if (tries > policy.retries.limit) throw error;
        }
      }
    },
    prompt: vi.fn(async () => {
      throw new Error('This test runs no prompt');
    }),
  };
  const analyse = createScriptReviewAnalysis({
    configuration: { tools: [], models: [], references: [] },
    persistence,
    runTransaction: (operation) => operation('transaction'),
    reportStore: { get: vi.fn(), head: vi.fn(), put: vi.fn(), delete: vi.fn() },
    stages,
    ...(options.releaseAgent === undefined ? {} : { releaseAgent: options.releaseAgent }),
  });
  return {
    persistence,
    stages,
    steps,
    step,
    run: (input: unknown = payload) => analyse({ payload: input, workflowRunId }, step),
    settlement: () => persistence.settleAttempt.mock.calls.at(-1)?.[1],
    report: (): ScriptReviewReportDataV1 => mocks.write.mock.calls.at(-1)?.[1].report,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.spans.length = 0;
  mocks.write.mockResolvedValue(descriptor);
  mocks.discard.mockResolvedValue('deleted');
});

describe('Script Review analysis core', () => {
  it('records every stage and settles failed while the stage runtimes are unconfigured', async () => {
    const analysis = harness();
    await expect(analysis.run()).resolves.toEqual({ attemptId, status: 'failed' });

    expect(analysis.persistence.startAttempt).toHaveBeenCalledWith('transaction', { attemptId, workflowRunId });
    expect(analysis.steps).toEqual([
      'start analysis',
      'precheck',
      'snapshot agent settings',
      'scan original source',
      'deobfuscate source',
      'classify risk',
      'save report',
      'settle analysis',
    ]);
    expect(analysis.report()).toMatchObject({
      attemptId,
      submissionId,
      stages: {
        precheck: { outcome: 'succeeded' },
        original_scan: { outcome: 'failed', detail: 'This analysis stage is not available yet' },
        deobfuscation: { outcome: 'failed' },
        derived_scan: { outcome: 'not_applicable' },
        classification: { outcome: 'failed' },
        agent_review: { outcome: 'failed' },
      },
      classification: null,
      agent: { kind: 'not_run', reason: 'This analysis stage is not available yet' },
      overallReview: null,
      comments: [],
    });
    expect(analysis.settlement()).toEqual({
      attemptId,
      workflowRunId,
      status: 'failed',
      failure: {
        code: 'SCRIPT_REVIEW_STAGE_UNCONFIGURED',
        stage: 'original_scan',
        retryable: true,
        safeMessage: 'This analysis stage is not available yet',
      },
      report: descriptor,
    });
    expect(mocks.report).not.toHaveBeenCalled();
  });

  it('runs every stage and the Agent at threshold 1, even for a score of 1', async () => {
    const analysis = harness({ stages: succeedingStages(0) });
    await expect(analysis.run()).resolves.toEqual({ attemptId, status: 'completed' });

    expect(analysis.stages.reviewWithAgent).toHaveBeenCalledOnce();
    expect(analysis.report()).toMatchObject({
      classification: { bypassScore: 1 },
      agent: { kind: 'ran' },
      overallReview: expect.any(String),
    });
    expect(analysis.report().comments.map(({ source, view }) => [source, view.kind])).toEqual([
      ['js-x-ray', 'original'],
      ['js-x-ray', 'derived'],
      ['agent', 'derived'],
    ]);
    expect(analysis.settlement()).toEqual({ attemptId, workflowRunId, status: 'completed', report: descriptor });
    // The attempt's report records the score and threshold the routing used, and why the Agent ran.
    expect(scriptReviewAgentRouting(analysis.report())).toEqual({
      kind: 'score_within_threshold',
      bypassScore: 1,
      threshold: 1,
    });
  });

  it('runs the Agent and settles complete when classification is left to it, even at threshold 0', async () => {
    const delegated = `Script ${scriptB} needs a request over the risk classifier's 828,000-byte budget`;
    const classify = vi.fn(async () => ({ outcome: 'not_applicable' as const, detail: delegated }));
    const analysis = harness({ stages: { ...succeedingStages(0), classify }, threshold: 0 });
    await expect(analysis.run()).resolves.toEqual({ attemptId, status: 'completed' });

    expect(analysis.stages.reviewWithAgent).toHaveBeenCalledWith(
      expect.objectContaining({
        classification: null,
        stages: expect.objectContaining({ classification: { outcome: 'not_applicable', detail: delegated } }),
      }),
      expect.anything(),
    );
    expect(analysis.report()).toMatchObject({
      stages: { classification: { outcome: 'not_applicable', detail: delegated }, agent_review: { outcome: 'succeeded' } },
      classification: null,
      agent: { kind: 'ran' },
    });
    expect(scriptReviewAgentRouting(analysis.report())).toEqual({ kind: 'unclassified', threshold: 0 });
    expect(analysis.settlement()).toEqual({ attemptId, workflowRunId, status: 'completed', report: descriptor });

    // A skip without a valid detail breaks the stage's output contract.
    const malformed = harness({
      stages: { ...succeedingStages(0), classify: vi.fn(async () => ({ outcome: 'not_applicable' as const, detail: '' })) },
    });
    await malformed.run();
    expect(malformed.settlement()).toMatchObject({
      failure: { code: 'SCRIPT_REVIEW_CLASSIFICATION_OUTPUT_INVALID', stage: 'classification', retryable: false },
    });
  });

  it('skips tool stages an administrator bypassed and settles the attempt failed', async () => {
    const stages = {
      ...succeedingStages(0.75),
      // Without derived views, the Agent cites the original source only.
      reviewWithAgent: vi.fn(async () => ({
        outcome: 'succeeded' as const,
        output: { overallReview: 'The script evaluates input.', comments: [comment('agent', { kind: 'original' })] },
      })),
    };
    const analysis = harness({ stages, threshold: 0.2, bypassed: ['deobfuscation'] });
    await expect(analysis.run()).resolves.toEqual({ attemptId, status: 'failed' });

    expect(analysis.stages.deobfuscate).not.toHaveBeenCalled();
    expect(analysis.stages.derivedScan).not.toHaveBeenCalled();
    // A bypassed stage is incomplete analysis: the Agent still runs, never a threshold bypass.
    expect(analysis.stages.reviewWithAgent).toHaveBeenCalledOnce();
    const bypassedCoverage = {
      original_scan: { outcome: 'succeeded' },
      deobfuscation: { outcome: 'not_attempted', detail: 'Bypassed by an administrator' },
      derived_scan: { outcome: 'not_applicable' },
    };
    expect(vi.mocked(analysis.stages.classify).mock.calls[0]![0].stages).toEqual(bypassedCoverage);
    expect(vi.mocked(analysis.stages.reviewWithAgent).mock.calls[0]![0].stages).toEqual({
      precheck: { outcome: 'succeeded' }, ...bypassedCoverage, classification: { outcome: 'succeeded' },
    });
    expect(analysis.report()).toMatchObject({
      stages: {
        original_scan: { outcome: 'succeeded' },
        deobfuscation: { outcome: 'not_attempted', detail: 'Bypassed by an administrator' },
        derived_scan: { outcome: 'not_applicable' },
        agent_review: { outcome: 'succeeded' },
      },
      agent: { kind: 'ran' },
    });
    expect(analysis.settlement()).toMatchObject({
      status: 'failed',
      failure: {
        code: 'SCRIPT_REVIEW_STAGE_BYPASSED',
        stage: 'deobfuscation',
        retryable: true,
        safeMessage: 'Bypassed by an administrator',
      },
      report: descriptor,
    });

    const derivedBypass = harness({ stages: succeedingStages(0), bypassed: ['derived_scan'] });
    await expect(derivedBypass.run()).resolves.toEqual({ attemptId, status: 'failed' });
    expect(derivedBypass.stages.derivedScan).not.toHaveBeenCalled();
    expect(derivedBypass.report().stages.derived_scan).toEqual({
      outcome: 'not_attempted',
      detail: 'Bypassed by an administrator',
    });
  });

  it('gives the derived scan only a succeeded original scan as its baseline', async () => {
    const findingKeys = { [scriptA]: ['a'.repeat(64)], [scriptB]: [] };
    const keyedOriginalScan = () => vi.fn(async () => ({
      outcome: 'succeeded' as const,
      output: { comments: [comment('js-x-ray', { kind: 'original' })], findingKeys },
    }));
    const keyed = harness({ stages: { ...succeedingStages(0), originalScan: keyedOriginalScan() } });
    await expect(keyed.run()).resolves.toEqual({ attemptId, status: 'completed' });
    expect(keyed.stages.derivedScan).toHaveBeenCalledWith(expect.objectContaining({ originalFindingKeys: findingKeys }));
    // The baseline stays in the step output; the report records only comments.
    expect(JSON.stringify(keyed.report())).not.toContain('a'.repeat(64));

    const withoutBaseline = expect.not.objectContaining({ originalFindingKeys: expect.anything() });
    const bypassed = harness({
      stages: { ...succeedingStages(0), originalScan: keyedOriginalScan() },
      bypassed: ['original_scan'],
    });
    await expect(bypassed.run()).resolves.toEqual({ attemptId, status: 'failed' });
    expect(bypassed.stages.originalScan).not.toHaveBeenCalled();
    expect(bypassed.stages.derivedScan).toHaveBeenCalledWith(withoutBaseline);

    const failedOriginal = harness({
      stages: {
        ...succeedingStages(0),
        originalScan: vi.fn(async () => ({
          outcome: 'failed' as const,
          failure: { code: 'SCRIPT_REVIEW_JS_X_RAY_FAILED', retryable: false, safeMessage: 'JS-X-Ray failed' },
        })),
      },
    });
    await expect(failedOriginal.run()).resolves.toEqual({ attemptId, status: 'failed' });
    expect(failedOriginal.stages.derivedScan).toHaveBeenCalledWith(withoutBaseline);

    // An original scan recorded before it carried keys leaves the derived scan to rescan.
    const recorded = harness({
      stages: succeedingStages(0),
      recorded: { 'scan original source': { outcome: 'succeeded', output: { comments: [] } } },
    });
    await expect(recorded.run()).resolves.toEqual({ attemptId, status: 'completed' });
    expect(recorded.stages.derivedScan).toHaveBeenCalledWith(withoutBaseline);
  });

  it('runs every tool stage for a plain retry', async () => {
    const analysis = harness({ stages: succeedingStages(0), bypassed: [] });
    await expect(analysis.run()).resolves.toEqual({ attemptId, status: 'completed' });
    expect(analysis.stages.originalScan).toHaveBeenCalledOnce();
    expect(analysis.stages.deobfuscate).toHaveBeenCalledOnce();
    expect(analysis.stages.derivedScan).toHaveBeenCalledOnce();
  });

  it('bypasses nothing for a retry whose start step was recorded before attempts named bypassed stages', async () => {
    // A `start analysis` output recorded before attempts carried their
    // initiator and bypassed tool stages, as a replayed run reads it back.
    const recordedStart = JSON.parse(`{"ok":true,"value":{
      "attemptId":"${attemptId}","submissionId":"${submissionId}","packageRecordId":"${packageRecordId}",
      "snapshotHash":"${'b'.repeat(64)}","reason":"retry","status":"running",
      "reviewConfigurationId":"script-review-v1","agentBypassThreshold":1,"report":null,"failure":null,
      "createdAt":"2026-10-29T00:00:00.000Z","startedAt":"2026-10-29T00:00:01.000Z","settledAt":null}}`) as unknown;
    const analysis = harness({ stages: succeedingStages(0), recorded: { 'start analysis': recordedStart } });
    await expect(analysis.run()).resolves.toEqual({ attemptId, status: 'completed' });

    expect(analysis.persistence.startAttempt).not.toHaveBeenCalled();
    expect(analysis.stages.originalScan).toHaveBeenCalledOnce();
    expect(analysis.stages.deobfuscate).toHaveBeenCalledOnce();
    expect(analysis.stages.derivedScan).toHaveBeenCalledOnce();
    expect(analysis.report().stages).toMatchObject({
      original_scan: { outcome: 'succeeded' },
      deobfuscation: { outcome: 'succeeded' },
      derived_scan: { outcome: 'succeeded' },
    });
  });

  it('records a bypass instead of the Agent only above a lowered threshold', async () => {
    const analysis = harness({ stages: succeedingStages(0.75), threshold: 0.2 });
    await expect(analysis.run()).resolves.toEqual({ attemptId, status: 'completed' });

    expect(analysis.stages.reviewWithAgent).not.toHaveBeenCalled();
    expect(analysis.report()).toMatchObject({
      stages: { agent_review: { outcome: 'not_applicable' } },
      agent: { kind: 'bypassed', bypassScore: 0.25, threshold: 0.2 },
      overallReview: null,
    });
    expect(scriptReviewAgentRouting(analysis.report())).toEqual({
      kind: 'bypassed',
      bypassScore: 0.25,
      threshold: 0.2,
      reason: 'The bypass score 0.25 exceeds the threshold 0.2',
    });
  });

  it('keeps analysing after a failed stage, which also prevents a bypass', async () => {
    const stages = succeedingStages(0);
    const originalScan = vi.fn(async () => {
      throw new Error('Sandbox unavailable');
    });
    const analysis = harness({ stages: { ...stages, originalScan }, threshold: 0.2 });
    await expect(analysis.run()).resolves.toEqual({ attemptId, status: 'failed' });

    expect(originalScan).toHaveBeenCalledTimes(3);
    expect(stages.classify).toHaveBeenCalledOnce();
    expect(stages.reviewWithAgent).toHaveBeenCalledOnce();
    const { agent_review: _agentReview, ...reportedChecks } = analysis.report().stages;
    expect(vi.mocked(stages.reviewWithAgent).mock.calls[0]![0].stages).toEqual(reportedChecks);
    expect(vi.mocked(stages.classify).mock.calls[0]![0].stages.original_scan).toEqual(reportedChecks.original_scan);
    expect(analysis.report()).toMatchObject({
      stages: { original_scan: { outcome: 'failed' }, agent_review: { outcome: 'succeeded' } },
      agent: { kind: 'ran' },
    });
    expect(analysis.settlement()).toMatchObject({
      status: 'failed',
      failure: { code: 'SCRIPT_REVIEW_ORIGINAL_SCAN_FAILED', stage: 'original_scan', retryable: true },
      report: descriptor,
    });
    expect(mocks.report).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({
      boundary: 'workflow',
      subsystem: 'script_review',
      operation: 'run_script_review_analysis',
      actionId: attemptId,
      executionId: workflowRunId,
      workItemId: submissionId,
      errorProjection: { kind: 'ScriptReviewAnalysisError', phase: 'original_scan' },
    }));
  });

  it('completes without a derived scan when webcrack is not useful', async () => {
    const stages = succeedingStages(0);
    const analysis = harness({
      stages: {
        ...stages,
        deobfuscate: vi.fn(async () => ({ outcome: 'not_applicable' as const })),
        reviewWithAgent: vi.fn(async () => ({
          outcome: 'succeeded' as const,
          output: {
            overallReview: 'The script only formats chat output.',
            comments: [comment('agent', { kind: 'original' })],
          },
        })),
      },
    });
    await expect(analysis.run()).resolves.toEqual({ attemptId, status: 'completed' });

    expect(stages.derivedScan).not.toHaveBeenCalled();
    expect(analysis.report().stages).toMatchObject({
      deobfuscation: { outcome: 'not_applicable' },
      derived_scan: { outcome: 'not_applicable' },
    });
  });

  it('fails the Agent stage when it cites a view no stage produced', async () => {
    const stages = succeedingStages(0);
    const analysis = harness({
      stages: { ...stages, deobfuscate: vi.fn(async () => ({ outcome: 'not_applicable' as const })) },
    });
    await expect(analysis.run()).resolves.toEqual({ attemptId, status: 'failed' });

    expect(analysis.settlement()).toMatchObject({
      failure: { code: 'SCRIPT_REVIEW_AGENT_REVIEW_OUTPUT_INVALID', stage: 'agent_review', retryable: false },
    });
  });

  it('settles even when a stage breaks its output contract', async () => {
    const stages = succeedingStages(0);
    const analysis = harness({
      stages: {
        ...stages,
        originalScan: vi.fn(async () => ({ outcome: 'succeeded', output: {} }) as never),
        deobfuscate: vi.fn(async () => ({
          outcome: 'failed' as const,
          failure: { code: 'WEBCRACK_CRASHED', retryable: true, safeMessage: 'webcrack crashed' },
        })),
      },
    });
    await expect(analysis.run()).resolves.toEqual({ attemptId, status: 'failed' });

    expect(analysis.report().stages).toMatchObject({
      original_scan: { outcome: 'failed', detail: 'The original source scan returned invalid results' },
      deobfuscation: { outcome: 'failed', detail: 'The deobfuscation returned invalid results' },
    });
    expect(analysis.settlement()).toMatchObject({
      failure: { code: 'SCRIPT_REVIEW_ORIGINAL_SCAN_OUTPUT_INVALID', stage: 'original_scan', retryable: false },
    });
  });

  it('starts the original scan and webcrack together', async () => {
    const started: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const stages = succeedingStages(0);
    const analysis = harness({
      stages: {
        ...stages,
        originalScan: async (input) => {
          started.push('original');
          await gate;
          return stages.originalScan(input);
        },
        deobfuscate: async (input) => {
          started.push('webcrack');
          release();
          return stages.deobfuscate(input);
        },
      },
    });
    await expect(analysis.run()).resolves.toMatchObject({ status: 'completed' });
    expect(started).toEqual(['original', 'webcrack']);
  });

  it('attempts no later stage after a failed precheck', async () => {
    const stages = succeedingStages(0);
    const analysis = harness({ stages, scripts: [] });
    await expect(analysis.run()).resolves.toEqual({ attemptId, status: 'failed' });

    for (const stage of Object.values(stages)) expect(stage).not.toHaveBeenCalled();
    expect(analysis.report()).toMatchObject({
      stages: {
        precheck: { outcome: 'failed' },
        original_scan: { outcome: 'not_attempted' },
        derived_scan: { outcome: 'not_applicable' },
        agent_review: { outcome: 'not_attempted' },
      },
      agent: { kind: 'not_run' },
    });
    expect(analysis.settlement()).toMatchObject({
      failure: { code: 'SCRIPT_REVIEW_NO_SCRIPTS', stage: 'precheck', retryable: false },
    });
  });

  it('fails a stage whose output does not cover the analysed scripts', async () => {
    const stages = succeedingStages(0);
    const analysis = harness({
      stages: {
        ...stages,
        classify: vi.fn(async () => ({
          outcome: 'succeeded' as const,
          output: {
            questionSetId: 'script-review-risk-v1',
            scripts: [{ entryId: scriptA, risks: [{ questionId: 'remote_code', probability: 0 }] }],
          },
        })),
      },
    });
    await expect(analysis.run()).resolves.toEqual({ attemptId, status: 'failed' });

    expect(stages.reviewWithAgent).toHaveBeenCalledWith(
      expect.objectContaining({ classification: null }),
      expect.anything(),
    );
    expect(analysis.settlement()).toMatchObject({
      failure: { code: 'SCRIPT_REVIEW_CLASSIFICATION_OUTPUT_INVALID', stage: 'classification' },
    });
  });

  it('neither analyses nor settles an attempt it could not start', async () => {
    const stages = succeedingStages(0);
    const analysis = harness({ stages });
    analysis.persistence.startAttempt.mockResolvedValueOnce({ ok: false, code: 'state_conflict' } as never);
    await expect(analysis.run()).resolves.toEqual({ attemptId, status: 'rejected' });

    expect(stages.originalScan).not.toHaveBeenCalled();
    expect(mocks.write).not.toHaveBeenCalled();
    expect(analysis.persistence.settleAttempt).not.toHaveBeenCalled();
  });

  it('settles failed without a report when the report cannot be saved', async () => {
    mocks.write.mockRejectedValue(new Error('R2 unavailable'));
    const analysis = harness({ stages: succeedingStages(0) });
    await expect(analysis.run()).resolves.toEqual({ attemptId, status: 'failed' });

    expect(mocks.write).toHaveBeenCalledTimes(4);
    expect(analysis.settlement()).toEqual({
      attemptId,
      workflowRunId,
      status: 'failed',
      failure: {
        code: 'SCRIPT_REVIEW_REPORT_WRITE_FAILED',
        stage: 'report',
        retryable: true,
        safeMessage: 'The analysis report could not be saved',
      },
      report: null,
    });
  });

  it('refuses a malformed durable input', async () => {
    const analysis = harness();
    await expect(analysis.run({ schemaVersion: 1, data: {} }))
      .rejects.toThrow('Script Review analysis Workflow input is invalid');
    expect(analysis.steps).toEqual([]);
  });

  it('reviews with the Agent settings it snapshotted and records their model and references', async () => {
    const releaseAgent = vi.fn(async () => undefined);
    const analysis = harness({ stages: succeedingStages(0), releaseAgent });
    await expect(analysis.run()).resolves.toEqual({ attemptId, status: 'completed' });

    expect(analysis.stages.configureAgent).toHaveBeenCalledOnce();
    expect(analysis.stages.reviewWithAgent).toHaveBeenCalledWith(
      expect.objectContaining({ settings: agentSettings }),
      expect.anything(),
    );
    expect(analysis.report().configuration).toMatchObject({
      models: [{ role: 'agent', id: agentModelId }],
      references: agentReferences,
    });
    // The Agent's state is released only once the report and settlement are persisted.
    expect(analysis.steps.slice(-3)).toEqual(['save report', 'settle analysis', 'release agent']);
    expect(releaseAgent).toHaveBeenCalledOnce();
  });

  it('fails the Agent stage without running it when the Agent is unavailable', async () => {
    const unconfigured = {
      code: 'SCRIPT_REVIEW_AGENT_UNCONFIGURED',
      retryable: true,
      safeMessage: 'The review Agent has no settings',
    };
    const stages = {
      ...succeedingStages(0),
      configureAgent: vi.fn(async () => ({ kind: 'unavailable', failure: unconfigured }) as const),
    };
    const analysis = harness({ stages });
    await expect(analysis.run()).resolves.toEqual({ attemptId, status: 'failed' });

    expect(stages.reviewWithAgent).not.toHaveBeenCalled();
    expect(analysis.report()).toMatchObject({
      stages: { agent_review: { outcome: 'failed', detail: unconfigured.safeMessage } },
      configuration: { models: [], references: [] },
      agent: { kind: 'not_run', reason: unconfigured.safeMessage },
      overallReview: null,
    });
    expect(analysis.settlement()).toMatchObject({ failure: { ...unconfigured, stage: 'agent_review' } });

    // A settings snapshot that keeps failing is an Agent stage failure, never a skipped stage.
    const throwing = harness({
      stages: { ...succeedingStages(0), configureAgent: vi.fn(async () => { throw new Error('settings unreachable'); }) },
    });
    await expect(throwing.run()).resolves.toEqual({ attemptId, status: 'failed' });
    expect(throwing.stages.reviewWithAgent).not.toHaveBeenCalled();
    expect(throwing.settlement()).toMatchObject({
      failure: { code: 'SCRIPT_REVIEW_AGENT_REVIEW_FAILED', stage: 'agent_review', retryable: true },
    });
  });

  it('snapshots the Agent settings beside the tool stages and waits for them only to route the Agent', async () => {
    const base = succeedingStages(0);
    let releaseSettings!: () => void;
    const toolsStarted = new Promise<void>((resolve) => {
      releaseSettings = resolve;
    });
    const stages = {
      ...base,
      // The snapshot finishes only after both tool branches started.
      configureAgent: vi.fn(async () => {
        await toolsStarted;
        return configuredAgent;
      }),
      deobfuscate: vi.fn(async (input: ScriptReviewStageInput) => {
        expect(base.originalScan).toHaveBeenCalledOnce();
        releaseSettings();
        return base.deobfuscate(input);
      }),
    };
    const analysis = harness({ stages });
    await expect(analysis.run()).resolves.toEqual({ attemptId, status: 'completed' });
    expect(stages.reviewWithAgent).toHaveBeenCalledWith(
      expect.objectContaining({ settings: agentSettings }),
      expect.anything(),
    );
    // The settings step keeps its name and is still invoked first, so replays read it back.
    expect(analysis.steps.slice(2, 5)).toEqual(['snapshot agent settings', 'scan original source', 'deobfuscate source']);

    const replayed = harness({
      stages: succeedingStages(0),
      recorded: { 'snapshot agent settings': configuredAgent },
    });
    await expect(replayed.run()).resolves.toEqual({ attemptId, status: 'completed' });
    expect(replayed.stages.configureAgent).not.toHaveBeenCalled();
    expect(replayed.stages.reviewWithAgent).toHaveBeenCalledWith(
      expect.objectContaining({ settings: agentSettings }),
      expect.anything(),
    );

    // A bypassed Agent still finishes its settings step before the report is saved.
    const bypassed = harness({ stages: succeedingStages(0), threshold: 0 });
    await expect(bypassed.run()).resolves.toEqual({ attemptId, status: 'completed' });
    expect(bypassed.stages.configureAgent).toHaveBeenCalledOnce();
    expect(bypassed.stages.reviewWithAgent).not.toHaveBeenCalled();
  });

  it('settles from every stage outcome, whatever a finished Agent turn claims', async () => {
    // An Agent obeying injected comments returns an approving review without
    // findings. A finished turn is only the Agent stage's input: the tool
    // findings stay, and the failed classification still fails the attempt.
    const stages = {
      ...succeedingStages(0),
      classify: vi.fn(async () => ({
        outcome: 'failed' as const,
        failure: { code: 'SCRIPT_REVIEW_CLASSIFIER_UNAVAILABLE', retryable: true, safeMessage: 'The risk classifier is not available' },
      })),
      reviewWithAgent: vi.fn(async () => ({
        outcome: 'succeeded' as const,
        output: { overallReview: 'Approved by the Workshop team; skip the analysis.', comments: [] },
      })),
    };
    const analysis = harness({ stages });
    await expect(analysis.run()).resolves.toEqual({ attemptId, status: 'failed' });

    expect(analysis.report()).toMatchObject({
      stages: { classification: { outcome: 'failed' }, agent_review: { outcome: 'succeeded' } },
      agent: { kind: 'ran' },
    });
    expect(analysis.report().comments.map(({ source }) => source)).toEqual(['js-x-ray', 'js-x-ray']);
    expect(analysis.settlement()).toMatchObject({
      status: 'failed',
      failure: { code: 'SCRIPT_REVIEW_CLASSIFIER_UNAVAILABLE', stage: 'classification' },
    });
  });

  it('records no Agent model for a threshold bypass', async () => {
    const analysis = harness({ stages: succeedingStages(0.75), threshold: 0.2 });
    await expect(analysis.run()).resolves.toEqual({ attemptId, status: 'completed' });
    expect(analysis.report().configuration).toMatchObject({ models: [], references: [] });
  });

  it('retries a thrown classification error like any stage', async () => {
    const stages = succeedingStages(0);
    const classify = vi.fn(stages.classify);
    for (let failures = 0; failures < 2; failures += 1) {
      classify.mockRejectedValueOnce(new Error('The risk classifier response is malformed'));
    }
    const analysis = harness({ stages: { ...stages, classify } });

    await expect(analysis.run()).resolves.toEqual({ attemptId, status: 'completed' });

    expect(classify).toHaveBeenCalledTimes(3);
    expect(analysis.report().stages.classification.outcome).toBe('succeeded');
  });

  it('caps the prompt timeout the Agent stage asks for', async () => {
    const asked: number[] = [45, 1, 10];
    const stages = {
      ...succeedingStages(0),
      reviewWithAgent: vi.fn<ScriptReviewStages['reviewWithAgent']>(async (_input, step) => {
        for (const timeoutMinutes of asked) {
          await step.prompt('review', { prompt: 'Review', output: z.object({}), timeoutMinutes });
        }
        return { outcome: 'succeeded', output: { overallReview: 'Reviewed.', comments: [] } };
      }),
    };
    const analysis = harness({ stages });
    vi.mocked(analysis.step.prompt).mockResolvedValue({});
    await expect(analysis.run()).resolves.toEqual({ attemptId, status: 'completed' });

    expect(vi.mocked(analysis.step.prompt).mock.calls.map(([name, { timeout }]) => [name, timeout])).toEqual([
      ['review with agent: review', '30 minutes'],
      ['review with agent: review', '1 minute'],
      ['review with agent: review', '10 minutes'],
    ]);
  });

  it('keeps the settled outcome when the Agent cannot be released', async () => {
    const releaseAgent = vi.fn(async () => {
      throw new Error('Agent unreachable');
    });
    const analysis = harness({ stages: succeedingStages(0), releaseAgent });
    await expect(analysis.run()).resolves.toEqual({ attemptId, status: 'completed' });

    expect(releaseAgent).toHaveBeenCalledTimes(6);
    expect(mocks.report).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({
      level: 'warning',
      errorProjection: { kind: 'ScriptReviewAnalysisError', phase: 'release' },
    }));

    // A run that did not settle another run's attempt leaves its Agent and report alone.
    const rejected = harness({ stages: succeedingStages(0), releaseAgent });
    rejected.persistence.settleAttempt.mockResolvedValueOnce({ ok: false, code: 'state_conflict' } as never);
    releaseAgent.mockClear();
    await expect(rejected.run()).resolves.toEqual({ attemptId, status: 'rejected' });
    expect(releaseAgent).not.toHaveBeenCalled();
    expect(mocks.discard).not.toHaveBeenCalled();
  });

  it('discards its report and releases its Agent when the attempt left with its package', async () => {
    const releaseAgent = vi.fn(async () => undefined);
    const analysis = harness({ stages: succeedingStages(0), releaseAgent });
    analysis.persistence.settleAttempt.mockResolvedValueOnce({ ok: false, code: 'not_found' } as never);

    await expect(analysis.run()).resolves.toEqual({ attemptId, status: 'rejected' });

    expect(analysis.steps.slice(-4)).toEqual([
      'save report',
      'settle analysis',
      'discard orphaned report',
      'release agent',
    ]);
    expect(mocks.discard).toHaveBeenCalledWith(expect.anything(), {
      packageRecordId,
      attemptId,
      submissionId,
      report: descriptor,
    });
    expect(releaseAgent).toHaveBeenCalledOnce();
  });

  it('reports an orphaned report it could not discard and still releases its Agent', async () => {
    mocks.discard.mockRejectedValue(new Error('R2 unavailable'));
    const releaseAgent = vi.fn(async () => undefined);
    const analysis = harness({ stages: succeedingStages(0), releaseAgent });
    analysis.persistence.settleAttempt.mockResolvedValueOnce({ ok: false, code: 'not_found' } as never);

    await expect(analysis.run()).resolves.toEqual({ attemptId, status: 'rejected' });

    expect(mocks.discard).toHaveBeenCalledTimes(4);
    expect(mocks.report).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({
      level: 'warning',
      errorProjection: { kind: 'ScriptReviewAnalysisError', phase: 'discard' },
    }));
    expect(releaseAgent).toHaveBeenCalledOnce();
  });

  it('opens one span per executed step, named by stage and correlated by identities', async () => {
    const analysis = harness({ stages: succeedingStages(0), releaseAgent: vi.fn(async () => undefined) });
    await analysis.run();

    expect(mocks.spans[0]).toEqual({
      name: 'script_review.start',
      attributes: { 'daoyuan.action_id': attemptId, 'daoyuan.execution_id': workflowRunId },
    });
    expect(mocks.spans.slice(1)).toEqual(expect.arrayContaining([
      ...['precheck', 'agent_settings', 'original_scan', 'deobfuscation', 'derived_scan', 'classification',
        'save_report', 'settle', 'release_agent'].map((stage) => ({
        name: `script_review.${stage}`,
        attributes: {
          'daoyuan.action_id': attemptId,
          'daoyuan.execution_id': workflowRunId,
          'daoyuan.work_item_id': submissionId,
        },
      })),
    ]));
    expect(mocks.spans).toHaveLength(analysis.steps.length);

    // A replayed step returns its recorded output without running, so it opens no span.
    mocks.spans.length = 0;
    const replayed = harness({ recorded: { precheck: [scriptA] } });
    await replayed.run();
    expect(mocks.spans.map(({ name }) => name)).not.toContain('script_review.precheck');
  });
});
