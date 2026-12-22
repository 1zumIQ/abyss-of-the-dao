import { describe, expect, it } from 'vitest';

import type { WorkshopAuthorValidationRunTransportV1 } from '@daoyuan/validation/domain';

import {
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
    expect(isAuthoringValidationCurrent(completedRun, 4)).toBe(true);
    expect(isAuthoringValidationStale(completedRun, 4)).toBe(false);
    expect(isAuthoringValidationCurrent(completedRun, 5)).toBe(false);
    expect(isAuthoringValidationStale(completedRun, 5)).toBe(true);
  });

  it('treats a server-reported stale run as stale even at the current revision', () => {
    const stale: WorkshopAuthorValidationRunTransportV1 = {
      ...completedRun,
      matchesDraftRevision: false,
      staleReasons: ['revision_changed'],
      isStale: true,
      canSubmit: false,
    };

    expect(isAuthoringValidationCurrent(stale, 4)).toBe(false);
    expect(isAuthoringValidationStale(stale, 4)).toBe(true);
  });
});
