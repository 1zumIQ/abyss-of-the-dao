import { afterEach, describe, expect, it, jest } from '@jest/globals';

import { getBasicSection, submitDraft } from './client';

const draftId = '01890d57-02d8-7cc1-98a1-123456789a01';
const validationRunId = '01890d57-02d8-7cc1-98a1-123456789a02';

const validationIdentity = Object.freeze({
  purpose: 'draft_gate' as const,
  validationRunId,
  revision: 7,
  rulesetVersion: 'workshop-v1',
  matchesDraftRevision: true,
  staleReasons: [],
  isStale: false,
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('Workshop authoring validation client', () => {
  it.each([
    [
      422,
      {
        outcome: 'validation_blocked' as const,
        validation: {
          ...validationIdentity,
          status: 'completed' as const,
          summary: {
            errorCount: 1,
            warningCount: 0,
            infoCount: 0,
            gate: 'blocked' as const,
          },
          canSubmit: false,
        },
      },
    ],
    [
      503,
      {
        outcome: 'validation_failed' as const,
        validation: {
          ...validationIdentity,
          status: 'failed' as const,
          failure: {
            code: 'rule_execution_failed' as const,
            message: 'Validation infrastructure failed.',
            retryable: true,
          },
          canSubmit: false,
        },
      },
    ],
  ] as const)(
    'decodes the structured submission outcome carried by HTTP %s',
    async (status, outcome) => {
      jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
        schemaVersion: 1,
        data: outcome,
      }), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }));

      await expect(submitDraft(draftId, 7)).resolves.toEqual(outcome);
    },
  );
});

describe('Workshop authoring browser transport compatibility', () => {
  const basic = {
    draftId,
    revision: 7,
    version: '1.0.0',
    displayName: 'Snow',
    summary: 'A package',
    updatedAt: '2030-01-01T00:00:00.000Z',
  };

  it('strips same-version envelope and data additions from a newer server', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      schemaVersion: 1,
      envelopeAddition: true,
      data: { ...basic, sameVersionAddition: true },
    }), {
      headers: { 'Content-Type': 'application/json' },
    }));

    await expect(getBasicSection(draftId)).resolves.toEqual(basic);
  });

  it('fails closed on an unknown future response version', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      schemaVersion: 2,
      data: basic,
    }), {
      headers: { 'Content-Type': 'application/json' },
    }));

    await expect(getBasicSection(draftId))
      .rejects.toThrow('服务器返回了不兼容的 Workshop 数据');
  });
});
