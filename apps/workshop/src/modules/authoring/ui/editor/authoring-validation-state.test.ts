import { describe, expect, it } from 'vitest';

import type { WorkshopAuthorValidationRunTransportV1 } from '@/modules/validation/domain';

import {
  authoringValidationFromRun,
  authoringValidationStaleReasons,
  isAuthoringValidationCurrent,
  isAuthoringValidationStale,
} from './authoring-validation-state';

const ids = {
  run: '01890d57-02d8-7cc1-98a1-123456789a01',
} as const;

const completedRun: WorkshopAuthorValidationRunTransportV1 = {
  purpose: 'draft_gate',
  validationRunId: ids.run,
  revision: 4,
  rulesetVersion: 'workshop-v1',
  matchesDraftRevision: true,
  staleReasons: [],
  isStale: false,
  status: 'completed',
  summary: {
    errorCount: 0,
    warningCount: 0,
    infoCount: 0,
    gate: 'passed',
  },
  canSubmit: true,
};

describe('authoring validation shared state', () => {
  it('invalidates a completed run immediately when the coordinator revision advances', () => {
    const result = authoringValidationFromRun(completedRun);

    expect(isAuthoringValidationCurrent(result.validation, 4)).toBe(true);
    expect(isAuthoringValidationStale(result.validation, 4)).toBe(false);
    expect(isAuthoringValidationCurrent(result.validation, 5)).toBe(false);
    expect(isAuthoringValidationStale(result.validation, 5)).toBe(true);
    expect(authoringValidationStaleReasons(result.validation, 5)).toEqual([
      'revision_changed',
    ]);
  });

  it('treats a server-reported stale run as stale even at the current revision', () => {
    const stale = authoringValidationFromRun({
      ...completedRun,
      matchesDraftRevision: false,
      staleReasons: ['revision_changed'],
      isStale: true,
      canSubmit: false,
    });

    expect(isAuthoringValidationCurrent(stale.validation, 4)).toBe(false);
    expect(isAuthoringValidationStale(stale.validation, 4)).toBe(true);
    expect(authoringValidationStaleReasons(stale.validation, 4)).toEqual(['revision_changed']);
  });
});
