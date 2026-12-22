import { RELEASE_DOCUMENT_MAX_ENTRIES } from '@daoyuan/domain/registry/snapshot-limits';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import { describe, expect, it } from 'vitest';

import {
  scriptReviewFailureCodec,
  scriptReviewWorkflowInputCodec,
  type ScriptReviewAnalysisStage,
} from './attempt';
import {
  SCRIPT_REVIEW_SNIPPET_MAX_BYTES,
  scriptReviewAgentRouting,
  scriptReviewReportCodec,
  scriptReviewReportIsComplete,
  type ScriptReviewReportDataV1,
} from './report';

const attemptId = '019b1022-8a8e-7a86-96e8-3d458ac37f01';
const submissionId = '019b1022-8a8e-7a86-96e8-3d458ac37f02';
const entryId = 'entry_019b1022-8a8e-7a86-96e8-3d458ac37f03';
const snapshotHash = 'a'.repeat(64);

// Literal v1 bytes: decoding them proves shipped reports stay readable.
const frozenFailureV1 = '{"schemaVersion":1,"data":{"code":"SCRIPT_REVIEW_SANDBOX_UNAVAILABLE","stage":"original_scan","retryable":true,"safeMessage":"The analysis sandbox was unavailable"}}';
const frozenWorkflowInputV1 = `{"schemaVersion":1,"data":{"attemptId":"${attemptId}"}}`;
const frozenReportV1 = `{"schemaVersion":1,"data":{"agent":{"kind":"ran"},"attemptId":"${attemptId}","classification":{"bypassScore":0.25,"questionSetId":"clef-risk-v1","scripts":[{"entryId":"${entryId}","risks":[{"probability":0.75,"questionId":"remote_code"}]}]},"comments":[{"entryId":"${entryId}","evidence":"demonstrated","explanation":"Loads and evaluates a remote module at startup.","location":{"endColumn":40,"endLine":3,"startColumn":1,"startLine":3},"riskLevel":"high","snippet":"import('https://example.test/x.js')","source":"agent","title":"Remote code loading","view":{"kind":"original"}}],"configuration":{"agentBypassThreshold":1,"models":[{"id":"@cf/cloudflare/clef","role":"classification"}],"references":[{"name":"tavern-helper","revision":"3.4.1"}],"reviewConfigurationId":"script-review-v1","tools":[{"name":"js-x-ray","version":"9.0.0"}]},"overallReview":"The script loads remote code.","snapshotHash":"${snapshotHash}","stages":{"agent_review":{"outcome":"succeeded"},"classification":{"outcome":"succeeded"},"deobfuscation":{"outcome":"not_applicable"},"derived_scan":{"outcome":"not_applicable"},"original_scan":{"outcome":"succeeded"},"precheck":{"outcome":"succeeded"}},"submissionId":"${submissionId}"}}`;

type Outcome = ScriptReviewReportDataV1['stages'][ScriptReviewAnalysisStage]['outcome'];

function completedReport(): ScriptReviewReportDataV1 {
  return decodeFrozenBytes(scriptReviewReportCodec, frozenReportV1).data;
}

function withStages(
  report: ScriptReviewReportDataV1,
  outcomes: Partial<Record<ScriptReviewAnalysisStage, Outcome>>,
): ScriptReviewReportDataV1['stages'] {
  const stages = { ...report.stages };
  for (const [stage, outcome] of Object.entries(outcomes)) {
    stages[stage as ScriptReviewAnalysisStage] = { outcome };
  }
  return stages;
}

function bypassedReport(): ScriptReviewReportDataV1 {
  const report = completedReport();
  return {
    ...report,
    configuration: { ...report.configuration, agentBypassThreshold: 0.2 },
    stages: withStages(report, { agent_review: 'not_applicable' }),
    agent: { kind: 'bypassed', bypassScore: 0.25, threshold: 0.2, reason: 'Low classified risk' },
    overallReview: null,
    comments: [],
  };
}

function accepts(data: unknown): boolean {
  return scriptReviewReportCodec.safeDecode({ schemaVersion: 1, data }).success;
}

describe('Script Review failure codec', () => {
  it('decodes frozen v1 failure bytes', () => {
    expect(decodeFrozenBytes(scriptReviewFailureCodec, frozenFailureV1).data).toEqual({
      code: 'SCRIPT_REVIEW_SANDBOX_UNAVAILABLE',
      stage: 'original_scan',
      retryable: true,
      safeMessage: 'The analysis sandbox was unavailable',
    });
  });

  it('strips unknown fields and fails closed on a future envelope version', () => {
    const { data } = decodeFrozenBytes(scriptReviewFailureCodec, frozenFailureV1);
    expect(scriptReviewFailureCodec.decode({ schemaVersion: 1, data: { ...data, extra: true } }).data)
      .toEqual(data);
    expect(scriptReviewFailureCodec.safeDecode({ schemaVersion: 2, data }).success).toBe(false);
  });
});

describe('Script Review Workflow input codec', () => {
  it('decodes frozen v1 input bytes', () => {
    expect(decodeFrozenBytes(scriptReviewWorkflowInputCodec, frozenWorkflowInputV1).data)
      .toEqual({ attemptId });
  });

  it('strips unknown fields and fails closed on another version or attempt identity', () => {
    const { data } = decodeFrozenBytes(scriptReviewWorkflowInputCodec, frozenWorkflowInputV1);
    expect(scriptReviewWorkflowInputCodec.decode({
      schemaVersion: 1,
      data: { ...data, __agentName: attemptId },
    }).data).toEqual(data);
    expect(scriptReviewWorkflowInputCodec.safeDecode({ schemaVersion: 2, data }).success).toBe(false);
    expect(scriptReviewWorkflowInputCodec.safeDecode({
      schemaVersion: 1,
      data: { attemptId: '019b1022-8a8e-4a86-96e8-3d458ac37f01' },
    }).success).toBe(false);
  });
});

describe('Script Review report codec', () => {
  it('stores a classification of every script one release may hold', () => {
    const report = completedReport();
    const [classified] = report.classification!.scripts;
    expect(accepts({
      ...report,
      classification: {
        ...report.classification!,
        scripts: Array.from({ length: RELEASE_DOCUMENT_MAX_ENTRIES }, () => classified!),
      },
    })).toBe(true);
  });

  it('decodes frozen v1 report bytes and round-trips them', () => {
    const report = completedReport();
    expect(report.agent).toEqual({ kind: 'ran' });
    expect(scriptReviewReportIsComplete(report)).toBe(true);
    expect(scriptReviewReportCodec.decode(scriptReviewReportCodec.encode(report)).data)
      .toEqual(report);
  });

  it('strips unknown fields and fails closed on a future envelope version', () => {
    const report = completedReport();
    expect(scriptReviewReportCodec.decode({ schemaVersion: 1, data: { ...report, extra: 1 } }).data)
      .toEqual(report);
    expect(scriptReviewReportCodec.safeDecode({ schemaVersion: 2, data: report }).success)
      .toBe(false);
  });

  it('records the upstream models of an Agent alias as an optional addition to v1', () => {
    const report = completedReport();
    // A report written before the addition names no upstream model.
    expect(report.configuration.models.every((model) => !('resolvedIds' in model))).toBe(true);
    const agent = { role: 'agent' as const, id: 'openai-responses:magpie/group/never-stuck@high', resolvedIds: ['deepseek-v4.1-flash'] };
    const resolved = { ...report, configuration: { ...report.configuration, models: [...report.configuration.models, agent] } };
    const encoded = scriptReviewReportCodec.encode(resolved);
    expect(encoded.schemaVersion).toBe(1);
    expect(scriptReviewReportCodec.decodeJson(JSON.stringify(encoded)).data.configuration.models.at(-1)).toEqual(agent);
    // An empty list is never written; absence already means none were reported.
    expect(scriptReviewReportCodec.safeDecode({
      schemaVersion: 1,
      data: { ...resolved, configuration: { ...resolved.configuration, models: [{ ...agent, resolvedIds: [] }] } },
    }).success).toBe(false);
  });

  /** A report that left classification to the Agent. */
  const delegated = (report: ScriptReviewReportDataV1) => ({
    ...report, stages: withStages(report, { classification: 'not_applicable' }), classification: null,
  });

  it.each<[string, () => unknown, boolean]>([
    ['a report missing a stage', () => {
      const { precheck: _precheck, ...stages } = completedReport().stages;
      return { ...completedReport(), stages };
    }, false],
    ['a failed original scan', () => ({ ...completedReport(), stages: withStages(completedReport(), { original_scan: 'failed' }) }), true],
    // Only webcrack, its derived scan, classification left to the Agent and a bypassed Agent may be skipped.
    ['a skipped original scan', () => ({
      ...completedReport(), stages: withStages(completedReport(), { original_scan: 'not_applicable' }),
    }), false],
    ['classification left to the Agent', () => delegated(completedReport()), true],
    // Classification left to the Agent records no scores, so it can never bypass the Agent.
    ['a bypass after classification left to the Agent', () => delegated(bypassedReport()), false],
    ['a derived scan without webcrack output', () => ({
      ...completedReport(), stages: withStages(completedReport(), { derived_scan: 'succeeded' }),
    }), false],
    ['webcrack output without its derived scan', () => ({
      ...completedReport(),
      stages: withStages(completedReport(), { deobfuscation: 'succeeded', derived_scan: 'not_applicable' }),
    }), false],
    ['webcrack output and its derived scan', () => ({
      ...completedReport(),
      stages: withStages(completedReport(), { deobfuscation: 'succeeded', derived_scan: 'succeeded' }),
    }), true],
    // A bypass is never presented as Agent review.
    ['a bypass', bypassedReport, true],
    ['a bypass with Agent comments', () => ({ ...bypassedReport(), comments: completedReport().comments }), false],
    ['a bypass with an overall review', () => ({ ...bypassedReport(), overallReview: 'Looks fine' }), false],
    // Only complete pre-Agent analysis above the threshold is bypassed.
    ['a bypass after a failed stage', () => ({
      ...bypassedReport(), stages: withStages(bypassedReport(), { original_scan: 'failed' }),
    }), false],
    ['a bypass at a score equal to its threshold', () => ({
      ...bypassedReport(),
      configuration: { ...bypassedReport().configuration, agentBypassThreshold: 0.25 },
      agent: { kind: 'bypassed', bypassScore: 0.25, threshold: 0.25, reason: 'Equal score' },
    }), false],
    ['a bypass under a stale threshold', () => ({
      ...bypassedReport(),
      agent: { kind: 'bypassed', bypassScore: 0.25, threshold: 0.1, reason: 'Stale threshold' },
    }), false],
    // The bypass score is the strongest classified risk.
    ['a bypass score other than the strongest risk', () => ({
      ...completedReport(), classification: { ...completedReport().classification!, bypassScore: 0.9 },
    }), false],
    // Classifications are kept exactly when the classification stage succeeded.
    ['classifications after a failed classification', () => ({
      ...completedReport(), stages: withStages(completedReport(), { classification: 'failed' }),
    }), false],
    ['a failed classification without classifications', () => ({
      ...completedReport(), stages: withStages(completedReport(), { classification: 'failed' }), classification: null,
    }), true],
    // Stored snippets are bounded by UTF-8 bytes.
    ['a snippet over its byte bound', () => ({
      ...completedReport(),
      comments: [{
        ...completedReport().comments[0], snippet: '道'.repeat(Math.floor(SCRIPT_REVIEW_SNIPPET_MAX_BYTES / 3) + 1),
      }],
    }), false],
    // Only tools and the Agent report findings; classifications stay apart.
    ['a finding from the classifier', () => ({
      ...completedReport(), comments: [{ ...completedReport().comments[0], source: 'classifier' }],
    }), false],
  ])('accepts %s: %s', (_case, data, accepted) => {
    expect(accepts(data())).toBe(accepted);
  });

  it.each<[string, () => ScriptReviewReportDataV1, boolean]>([
    ['a failed stage', () => ({ ...completedReport(), stages: withStages(completedReport(), { original_scan: 'failed' }) }), false],
    ['classification left to the Agent', () => delegated(completedReport()), true],
    ['a bypassed Agent', bypassedReport, true],
  ])('counts a report with %s complete: %s', (_case, report, complete) => {
    expect(scriptReviewReportIsComplete(report())).toBe(complete);
  });
});

describe('Script Review Agent routing', () => {
  it('keeps a bypass and its recorded reason', () => {
    expect(scriptReviewAgentRouting(bypassedReport())).toEqual({
      kind: 'bypassed',
      bypassScore: 0.25,
      threshold: 0.2,
      reason: 'Low classified risk',
    });
  });

  it('explains an Agent run from the recorded classification, stages and threshold', () => {
    const report = completedReport();
    expect(scriptReviewAgentRouting(report)).toEqual({ kind: 'score_within_threshold', bypassScore: 0.25, threshold: 1 });
    expect(scriptReviewAgentRouting({ ...report, stages: withStages(report, { original_scan: 'failed' }) })).toEqual({
      kind: 'pre_agent_incomplete',
      bypassScore: 0.25,
      threshold: 1,
    });
    expect(scriptReviewAgentRouting({
      ...report,
      stages: withStages(report, { classification: 'not_attempted' }),
      classification: null,
    })).toEqual({ kind: 'unclassified', threshold: 1 });
  });

  it('reports no routing after a failed precheck', () => {
    const report = completedReport();
    expect(scriptReviewAgentRouting({
      ...report,
      stages: withStages(report, { precheck: 'failed', agent_review: 'not_attempted' }),
      classification: null,
      agent: { kind: 'not_run', reason: 'The precheck failed' },
    })).toBeNull();
  });
});
