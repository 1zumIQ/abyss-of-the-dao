import { describe, expect, it } from '@jest/globals';

import {
  workshopAuthorSubmitDraftTransportResponseSchemaV1,
  workshopAuthorValidationRunTransportResponseSchemaV1,
} from './author-transport';

const validationRunId = '01890d57-02d8-7cc1-98a1-123456789a01';
const safeRun = Object.freeze({
  purpose: 'draft_gate' as const,
  validationRunId,
  revision: 7,
  rulesetVersion: 'workshop-v1',
  matchesDraftRevision: true,
  staleReasons: [],
  isStale: false,
  status: 'completed' as const,
  summary: {
    errorCount: 0,
    warningCount: 0,
    infoCount: 0,
    gate: 'passed' as const,
  },
  canSubmit: true,
});

describe('Workshop author validation transport', () => {
  it('strips current-version additions and rejects future versions', () => {
    expect(workshopAuthorValidationRunTransportResponseSchemaV1.safeParse({
      schemaVersion: 1,
      data: safeRun,
    }).success).toBe(true);
    expect(workshopAuthorValidationRunTransportResponseSchemaV1.safeParse({
      schemaVersion: 2,
      data: safeRun,
    }).success).toBe(false);
    expect(workshopAuthorValidationRunTransportResponseSchemaV1.parse({
      schemaVersion: 1,
      envelopeExtension: true,
      data: {
        ...safeRun,
        snapshotId: validationRunId,
        findings: [{ private: 'must not cross the browser boundary' }],
      },
    })).toEqual({ schemaVersion: 1, data: safeRun });
  });

  it('keeps submission mutations summary-only even when a service value includes findings', () => {
    const blockedRun = {
      ...safeRun,
      summary: {
        errorCount: 1,
        warningCount: 0,
        infoCount: 0,
        gate: 'blocked' as const,
      },
      canSubmit: false,
    };

    expect(workshopAuthorSubmitDraftTransportResponseSchemaV1.parse({
      schemaVersion: 1,
      data: {
        outcome: 'validation_blocked',
        validation: {
          ...blockedRun,
          findings: [{ private: 'must not cross the browser boundary' }],
        },
      },
    })).toEqual({
      schemaVersion: 1,
      data: {
        outcome: 'validation_blocked',
        validation: blockedRun,
      },
    });
  });

  it('rejects outcome and validation-state mismatches', () => {
    expect(workshopAuthorSubmitDraftTransportResponseSchemaV1.safeParse({
      schemaVersion: 1,
      data: {
        outcome: 'validation_failed',
        validation: safeRun,
      },
    }).success).toBe(false);
    expect(workshopAuthorSubmitDraftTransportResponseSchemaV1.safeParse({
      schemaVersion: 2,
      data: {
        outcome: 'validation_pending',
        validation: {
          ...safeRun,
          status: 'queued',
          summary: undefined,
          canSubmit: false,
        },
      },
    }).success).toBe(false);
  });
});
