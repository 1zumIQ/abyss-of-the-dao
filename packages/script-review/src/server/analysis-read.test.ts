import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import {
  scriptReviewAnalysisViewCodec,
  scriptReviewViewToken,
  type ScriptReviewAvailableAnalysisView,
} from '@daoyuan/script-review/domain/analysis-view';
import type { ScriptReviewDecisionRecord } from '@daoyuan/script-review/domain/decision-evidence';
import {
  cleanScriptReviewReport,
  scriptReviewReportFixtureIds,
  scriptReviewSandboxFailureFixture as failure,
} from '@daoyuan/script-review/testing/report-fixtures';

import { createMemoryScriptReviewReportStore, failedScriptReviewReport } from './__fixtures__/test-fixtures';
import { createScriptReviewAnalysisReader } from './analysis-read';
import type { ScriptReviewAttempt, ScriptReviewPersistenceResult } from './persistence';
import { writeScriptReviewReport, type ScriptReviewReportStore } from './report-storage';
import { mintScriptReviewViewToken } from './view-token';

const { attemptId, submissionId, snapshotHash, badgeEntryId: scriptEntryId } = scriptReviewReportFixtureIds;
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac36001';
const adminProfileId = '019b1022-8a8e-7a86-96e8-3d458ac36201';
const submission = Object.freeze({ submissionId, snapshotHash });

const actor = (roles: WorkshopActor['roles']): WorkshopActor => ({
  profileId: '019b1022-8a8e-7a86-96e8-3d458ac36202',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles,
});
const admin = actor(['admin']);
const moderator = actor(['moderator']);

const decisionRecord: ScriptReviewDecisionRecord = {
  shown: { kind: 'no_attempt' },
  atDecision: { kind: 'attempt', attemptId, status: 'failed' },
  recordedAt: '2026-10-29T00:00:03.000Z',
};

function attempt(overrides: Partial<ScriptReviewAttempt> = {}): ScriptReviewAttempt {
  return {
    attemptId,
    submissionId,
    packageRecordId,
    snapshotHash,
    reason: 'initial',
    status: 'pending',
    reviewConfigurationId: 'script-review-v1',
    agentBypassThreshold: 1,
    initiatedByProfileId: null,
    bypassedToolStages: [],
    report: null,
    failure: null,
    createdAt: '2026-10-29T00:00:00.000Z',
    startedAt: null,
    settledAt: null,
    ...overrides,
  };
}

const ok = <Value>(value: Value): ScriptReviewPersistenceResult<Value> => ({ ok: true, value });
const dataIntegrity = { ok: false, code: 'data_integrity' } as const;

let store: ScriptReviewReportStore;

async function settledAttempt(
  status: 'completed' | 'failed',
  overrides: Partial<ScriptReviewAttempt> = {},
): Promise<ScriptReviewAttempt> {
  const report = await writeScriptReviewReport(store, {
    packageRecordId,
    report: status === 'completed' ? cleanScriptReviewReport() : failedScriptReviewReport(),
  });
  return attempt({
    status,
    report,
    failure: status === 'failed' ? failure : null,
    startedAt: '2026-10-29T00:00:01.000Z',
    settledAt: '2026-10-29T00:00:02.000Z',
    ...overrides,
  });
}

function reader(history: Readonly<{
  attempts?: readonly ScriptReviewAttempt[] | 'data_integrity';
  scripts?: readonly string[];
  record?: ScriptReviewDecisionRecord | null;
}> = {}) {
  const onReportUnavailable = vi.fn();
  const analysis = createScriptReviewAnalysisReader<string>({
    attempts: {
      listSubmissionAttempts: async () => history.attempts === 'data_integrity' ? dataIntegrity : ok(history.attempts ?? []),
      readSubmissionScriptEntryIds: async () => ok(history.scripts ?? [scriptEntryId]),
      readSubmissionReviewSubject: async () => ok({
        summary: 'A package.',
        readme: null,
        scripts: [{
          entryId: scriptEntryId,
          name: 'Round counter',
          enabled: true,
          info: '',
          content: 'let rounds = 0;',
          buttons: { enabled: true, buttons: [] },
          data: {},
        }],
      }),
    },
    evidence: { readSubmissionDecisionEvidence: async () => ok(history.record ?? null) },
    onReportUnavailable,
  });
  const view = async (viewer: WorkshopActor = admin, reports: Pick<ScriptReviewReportStore, 'get'> = store) => (
    analysis.present(await analysis.readFacts(viewer, 'transaction', submission), reports)
  );
  return { view, onReportUnavailable };
}

const available = (view: unknown) => view as ScriptReviewAvailableAnalysisView;

beforeEach(() => {
  store = createMemoryScriptReviewReportStore().store;
});

describe('Script Review analysis view', () => {
  it('shows no analysis for a scriptless submission', async () => {
    const view = await reader({ scripts: [] }).view();
    expect(view).toEqual({ state: 'not_applicable' });
    expect(scriptReviewViewToken(view)).toBeNull();
  });

  it('shows unreadable attempts as unavailable beside the decision record', async () => {
    const view = await reader({ attempts: 'data_integrity', record: decisionRecord }).view();
    expect(view).toEqual({
      state: 'unavailable',
      viewToken: mintScriptReviewViewToken(submissionId, { kind: 'unavailable' }),
      decisionRecord,
    });
  });

  it('shows a script submission whose analysis is not admitted yet', async () => {
    await expect(reader().view()).resolves.toEqual({
      state: 'available',
      viewToken: mintScriptReviewViewToken(submissionId, { kind: 'no_attempt' }),
      attempt: null,
      report: { kind: 'none' },
      scriptNames: {},
      decisionRecord: null,
      retry: null,
    });
  });

  it('shows a running attempt without a report', async () => {
    const running = attempt({ status: 'running', startedAt: '2026-10-29T00:00:01.000Z' });
    const view = available(await reader({ attempts: [running] }).view());
    expect(view).toMatchObject({ attempt: { attemptId, status: 'running' }, report: { kind: 'none' }, retry: null });
    expect(view.viewToken).toBe(mintScriptReviewViewToken(submissionId, {
      kind: 'attempt',
      attemptId,
      status: 'running',
      report: 'none',
    }));
  });

  it('delivers the verified report with script names and names that view in its token', async () => {
    const completed = await settledAttempt('completed');
    const view = available(await reader({ attempts: [completed] }).view());
    expect(view).toMatchObject({
      attempt: { attemptId, status: 'completed', failure: null, origin: { reason: 'initial' } },
      report: { kind: 'present', report: cleanScriptReviewReport() },
      scriptNames: { [scriptEntryId]: 'Round counter' },
      retry: null,
    });
    expect(view.viewToken).toBe(mintScriptReviewViewToken(submissionId, {
      kind: 'attempt',
      attemptId,
      status: 'completed',
      report: 'present',
    }));
  });

  it('shows a report it cannot read or verify as unavailable, and names that view', async () => {
    const completed = await settledAttempt('completed');
    const unreadable = reader({ attempts: [completed] });
    const outage = new Error('Private storage unavailable');
    const view = available(await unreadable.view(admin, { get: async () => { throw outage; } }));
    expect(view.report).toEqual({ kind: 'unavailable' });
    expect(view.viewToken).toBe(mintScriptReviewViewToken(submissionId, {
      kind: 'attempt',
      attemptId,
      status: 'completed',
      report: 'unavailable',
    }));
    expect(unreadable.onReportUnavailable).toHaveBeenCalledWith(outage, { attemptId, submissionId });

    const replaced = available(await reader({
      attempts: [{ ...completed, report: { ...completed.report!, etag: '"replaced"' } }],
    }).view());
    expect(replaced.report).toEqual({ kind: 'unavailable' });
  });

  it('offers administrators a retry of the latest failure with its failed tool stages preselected', async () => {
    const failed = await settledAttempt('failed');
    const view = available(await reader({ attempts: [failed] }).view(admin));
    expect(view).toMatchObject({
      attempt: { status: 'failed', failure },
      report: { kind: 'present' },
      retry: { afterAttemptId: attemptId, failedStages: ['original_scan', 'deobfuscation'] },
    });

    await expect(reader({ attempts: [failed] }).view(moderator)).resolves.toMatchObject({ retry: null });
    // Private storage writes each attempt's report once, so the completed one needs its own store.
    store = createMemoryScriptReviewReportStore().store;
    await expect(reader({ attempts: [await settledAttempt('completed')] }).view(admin))
      .resolves.toMatchObject({ retry: null });
    // Without a delivered report there is nothing to preselect.
    const withoutReport = attempt({ status: 'failed', failure, settledAt: '2026-10-29T00:00:02.000Z' });
    await expect(reader({ attempts: [withoutReport] }).view(admin)).resolves.toMatchObject({
      report: { kind: 'none' },
      retry: { afterAttemptId: attemptId, failedStages: [] },
    });
    await expect(reader({ attempts: [failed] }).view(admin, { get: async () => null })).resolves.toMatchObject({
      report: { kind: 'unavailable' },
      retry: { afterAttemptId: attemptId, failedStages: [] },
    });
  });

  it('shows a retry and its bypassed stages without naming the administrator or storage', async () => {
    const retried = await settledAttempt('failed', {
      reason: 'retry',
      initiatedByProfileId: adminProfileId,
      bypassedToolStages: ['deobfuscation'],
    });
    const view = await reader({ attempts: [retried], record: decisionRecord }).view();
    expect(view).toMatchObject({
      attempt: { origin: { reason: 'retry', bypassedStages: ['deobfuscation'] } },
      decisionRecord,
    });

    const encoded = scriptReviewAnalysisViewCodec.encodeJson(view);
    expect(scriptReviewAnalysisViewCodec.decodeJson(encoded).data).toEqual(view);
    expect(encoded).not.toContain(adminProfileId);
    expect(encoded).not.toContain(retried.report!.pathname);
    expect(encoded).not.toContain(retried.report!.sha256);
    expect(encoded).not.toContain(retried.report!.etag.slice(1, -1));
  });
});
