import { describe, expect, it } from 'vitest';

import {
  formatWorkshopRebaselineFailure,
  projectWorkshopRebaselineError,
  throwWorkshopRebaselineOperationError,
  withWorkshopRebaselineStage,
  WorkshopRebaselineError,
} from './rebaseline-errors';

describe('Workshop rebaseline error handling', () => {
  it('reports an operator stage while retaining a safe provider code and cause', async () => {
    const providerError = Object.assign(new Error('credential must stay private'), {
      code: '57P01',
    });

    const failure = await withWorkshopRebaselineStage({
      code: 'FRESH_CONNECTION_VERIFICATION_FAILED',
      mutationPerformed: true,
    }, () => Promise.reject(providerError)).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(WorkshopRebaselineError);
    expect(failure).toMatchObject({
      code: 'FRESH_CONNECTION_VERIFICATION_FAILED',
      stage: 'FRESH_CONNECTION_VERIFICATION_FAILED',
      causeCodes: ['PROVIDER_57P01'],
      mutationPerformed: true,
      cause: providerError,
    });
  });

  it('upgrades mutation evidence without replacing an explicit failure code', async () => {
    const explicit = new WorkshopRebaselineError({
      code: 'DATABASE_FENCE_MISMATCH',
      stage: 'DATABASE_FENCE_MISMATCH',
    });

    const failure = await withWorkshopRebaselineStage({
      code: 'FRESH_CONNECTION_VERIFICATION_FAILED',
      mutationPerformed: true,
    }, () => Promise.reject(explicit)).catch((error: unknown) => error);

    expect(projectWorkshopRebaselineError(failure, {
      fallbackCode: 'OPERATOR_APPLY_FAILED',
    })).toEqual({
      code: 'DATABASE_FENCE_MISMATCH',
      stage: 'DATABASE_FENCE_MISMATCH',
      causeCodes: [],
      mutationPerformed: true,
    });
  });

  it('preserves both an operation failure and a cleanup failure', () => {
    const operationError = new Error('operation details');
    const cleanupError = new Error('cleanup details');

    let failure: unknown;
    try {
      throwWorkshopRebaselineOperationError(
        operationError,
        [cleanupError],
        {
          code: 'FRESH_CONNECTION_VERIFICATION_FAILED',
          mutationPerformed: true,
        },
      );
    } catch (error) {
      failure = error;
    }

    expect(failure).toBeInstanceOf(WorkshopRebaselineError);
    expect(failure).toMatchObject({
      code: 'FRESH_CONNECTION_VERIFICATION_FAILED',
      causeCodes: [
        'UNCLASSIFIED_OPERATION_CAUSE',
        'UNCLASSIFIED_CLEANUP_CAUSE',
      ],
      mutationPerformed: true,
    });
    expect((failure as Error).cause).toBeInstanceOf(AggregateError);
    expect(((failure as Error).cause as AggregateError).errors.map(String)).toEqual([
      'Error: operation details',
      'Error: cleanup details',
    ]);
  });

  it('does not expose an unsafe error message', () => {
    expect(projectWorkshopRebaselineError(
      new Error('Bearer top-secret-value'),
      { fallbackCode: 'REMOTE_PREFLIGHT_FAILED' },
    )).toEqual({
      code: 'REMOTE_PREFLIGHT_FAILED',
      stage: 'REMOTE_PREFLIGHT_FAILED',
      causeCodes: [],
      mutationPerformed: false,
    });
  });

  it('retains mutation evidence from an aggregate cause', () => {
    const mutationFailure = new WorkshopRebaselineError({
      code: 'DATABASE_RESET_FAILED',
      stage: 'DATABASE_RESET_FAILED',
      mutationPerformed: true,
    });

    expect(projectWorkshopRebaselineError(
      new AggregateError([
        new Error('cleanup details'),
        mutationFailure,
      ]),
      { fallbackCode: 'OPERATOR_APPLY_FAILED' },
    )).toEqual({
      code: 'OPERATOR_APPLY_FAILED',
      stage: 'OPERATOR_APPLY_FAILED',
      causeCodes: ['UNCLASSIFIED_CAUSE', 'DATABASE_RESET_FAILED'],
      mutationPerformed: true,
    });
  });

  it('formats only stable stage and cause codes', () => {
    expect(formatWorkshopRebaselineFailure({
      code: 'CLOUDFLARE_REQUEST_FAILED',
      stage: 'CLOUDFLARE_PROVIDER_REQUEST_FAILED',
      causeCodes: ['PROVIDER_ETIMEDOUT'],
      mutationPerformed: false,
    })).toBe(
      'CLOUDFLARE_REQUEST_FAILED; '
      + 'stage=CLOUDFLARE_PROVIDER_REQUEST_FAILED; '
      + 'causes=PROVIDER_ETIMEDOUT',
    );
  });
});
