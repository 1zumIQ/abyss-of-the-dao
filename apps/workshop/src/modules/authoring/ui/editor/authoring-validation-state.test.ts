import { describe, expect, it } from '@jest/globals';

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

  it('projects safe stale transport into the shared issues source', () => {
    const current = authoringValidationFromRun(completedRun);
    const stale = authoringValidationFromRun({
      ...completedRun,
      matchesDraftRevision: false,
      staleReasons: ['revision_changed'],
      isStale: true,
      canSubmit: false,
    });

    expect(current.validation).toMatchObject({
      validationRunId: ids.run,
      revision: 4,
      status: 'completed',
      canSubmit: true,
    });
    expect(current).not.toHaveProperty('findings');
    expect(isAuthoringValidationCurrent(current.validation, 4)).toBe(true);
    expect(stale.validation).toMatchObject({
      isStale: true,
      matchesDraftRevision: false,
      staleReasons: ['revision_changed'],
      canSubmit: false,
    });
  });
});
