import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  validationFindingSchemaV1,
  validationLocatorSchemaV1,
} from '@daoyuan/rules/findings';

import {
  reviewFeedbackSchemaV1,
  validationReportCodec,
} from './validation';

const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const runId = '01890d57-02d8-7cc1-98a1-123456789abc';

/**
 * Frozen bytes of the release-revision v1 validation report writers; the
 * report codec is single-version, so the fixtures pin the current reader
 * against both shipped status branches (strict object shapes).
 */
const frozenCompletedReportV1 = '{"schemaVersion":1,"data":{"status":"completed","runId":"019b1022-8a8e-7a86-96e8-3d458ac32001","draftId":"019b1022-8a8e-7a86-96e8-3d458ac32002","revision":3,"snapshotHash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","rulesetVersion":"2026.09","findings":[{"source":"validation","ruleId":"assets.path_unique","ruleVersion":"1.0.0","code":"asset_path_conflict","severity":"error","message":"资源虚拟路径重复","locator":{"area":"package","target":{"kind":"package"}},"relatedLocators":[]}]}}';

const frozenFailedReportV1 = '{"schemaVersion":1,"data":{"status":"failed","runId":"019b1022-8a8e-7a86-96e8-3d458ac32001","draftId":"019b1022-8a8e-7a86-96e8-3d458ac32002","revision":4,"snapshotHash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","rulesetVersion":"2026.09","failure":{"code":"snapshot_unavailable","message":"草稿快照暂不可用","retryable":true}}}';

describe('validation report codec', () => {
  it('reads the shipped frozen completed-report bytes at the current reader', () => {
    const decoded = decodeFrozenBytes(validationReportCodec, frozenCompletedReportV1);

    expect(decoded.schemaVersion).toBe(1);
    if (decoded.data.status !== 'completed') {
      throw new Error('Expected the frozen completed report to stay completed');
    }
    expect(decoded.data.findings[0]).toMatchObject({
      code: 'asset_path_conflict',
      severity: 'error',
      locator: { area: 'package' },
    });
  });

  it('reads the shipped frozen failed-report bytes at the current reader', () => {
    const decoded = decodeFrozenBytes(validationReportCodec, frozenFailedReportV1);

    expect(decoded.schemaVersion).toBe(1);
    if (decoded.data.status !== 'failed') {
      throw new Error('Expected the frozen failed report to stay failed');
    }
    expect(decoded.data.failure).toMatchObject({
      code: 'snapshot_unavailable',
      retryable: true,
    });
  });

  it('fails closed on a future report envelope version', () => {
    expect(validationReportCodec.safeDecode({
      ...decodeFrozenBytes(validationReportCodec, frozenCompletedReportV1),
      schemaVersion: 2,
    }).success).toBe(false);
  });
});

describe('validation report contracts', () => {
  it('models completed findings separately from infrastructure failure', () => {
    const finding = {
      source: 'validation' as const,
      ruleId: 'entry-schema-v1',
      ruleVersion: '1',
      code: 'invalid_entry',
      severity: 'error' as const,
      message: 'Entry is incomplete',
      locator: {
        area: 'entries' as const,
        target: { kind: 'entry' as const, entryId },
        pointer: '/content',
      },
      relatedLocators: [],
    };
    expect(validationFindingSchemaV1.safeParse(finding).success).toBe(true);

    const report = {
      runId,
      draftId: runId,
      revision: 3,
      snapshotHash: 'c'.repeat(64),
      rulesetVersion: 'workshop-v1',
      status: 'completed' as const,
      findings: [finding],
    };
    expect(validationReportCodec.decode(validationReportCodec.encode(report)).data).toEqual(report);
    expect(validationReportCodec.decode({
      ...validationReportCodec.encode(report),
      extension: true,
      data: { ...report, extension: true },
    })).toEqual(validationReportCodec.encode(report));
    expect(validationReportCodec.safeDecode({
      schemaVersion: 2,
      data: report,
    }).success).toBe(false);
  });

  it('shares coherent locators with explicitly sourced review feedback', () => {
    expect(validationLocatorSchemaV1.safeParse({
      area: 'readme',
      target: { kind: 'entry', entryId },
    }).success).toBe(false);
    expect(reviewFeedbackSchemaV1.safeParse({
      source: 'review',
      feedbackId: runId,
      code: 'review_revision_requested',
      message: 'Clarify this entry',
      locator: {
        area: 'entries',
        target: { kind: 'entry', entryId },
        pointer: '/content',
      },
      relatedLocators: [],
    }).success).toBe(true);
  });
});
