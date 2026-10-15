import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import {
  createSanitizedWorkshopFailure,
  type WorkshopFailureContext,
} from '@/platform/observability';
import {
  enrichWorkshopFailureContext,
  readWorkshopFailurePhase,
  recordWorkshopFailurePhase,
  runWorkshopFailurePhase,
  runWorkshopFailurePhaseSync,
  transferWorkshopFailurePhase,
} from './failure-phase';

afterEach(() => vi.restoreAllMocks());

const context: WorkshopFailureContext = {
  boundary: 'http',
  subsystem: 'validation',
  operation: 'validate_draft',
  httpStatus: 503,
  httpCode: 'SERVICE_UNAVAILABLE',
};

describe('Workshop failure phase diagnostics', () => {
  it('preserves the thrown object and deepest phase with its elapsed time', async () => {
    const error = Object.freeze(Object.assign(new Error('private SQL and credentials'), {
      code: '23505',
    }));
    vi.spyOn(performance, 'now')
      .mockReturnValueOnce(100)
      .mockReturnValueOnce(103)
      .mockReturnValueOnce(120)
      .mockReturnValueOnce(140);

    await expect(runWorkshopFailurePhase('runtime_initialization', () => (
      runWorkshopFailurePhase('validation_snapshot', async () => { throw error; })
    ))).rejects.toBe(error);
    expect(readWorkshopFailurePhase(error)).toEqual({
      phase: 'validation_snapshot',
      durationMs: 17,
      classification: 'database_constraint',
      code: '23505',
    });
  });

  it('keeps unrelated concurrent failures in their own operation phases', async () => {
    const first = Object.assign(new Error('first private request'), { code: '40001' });
    const second = Object.assign(new Error('second private request'), { code: 'ECONNRESET' });
    const results = await Promise.allSettled([
      runWorkshopFailurePhase('validation_admission', async () => { throw first; }),
      runWorkshopFailurePhase('workflow_dispatch', async () => { throw second; }),
    ]);

    expect(results).toEqual([
      { status: 'rejected', reason: first },
      { status: 'rejected', reason: second },
    ]);
    expect(readWorkshopFailurePhase(first)).toMatchObject({
      phase: 'validation_admission', classification: 'database_serialization',
    });
    expect(readWorkshopFailurePhase(second)).toMatchObject({
      phase: 'workflow_dispatch', classification: 'network_connection',
    });
  });

  it.each([
    ['08006', 'database_connection'],
    ['ETIMEDOUT', 'network_timeout'],
    ['23503', 'database_constraint'],
    ['40P01', 'database_deadlock'],
    ['28P01', 'database_configuration'],
    ['42P01', 'database_schema'],
    ['57014', 'database_query_cancelled'],
    ['55P03', 'database_lock_unavailable'],
    ['53300', 'database_capacity'],
    ['WORKSHOP_DATABASE_CONFIGURATION_INVALID', 'database_configuration'],
    ['WORKSHOP_IDENTITY_KEY_CONFIGURATION_INVALID', 'configuration'],
    ['WORKSHOP_BROWSER_JSON_RESPONSE_TOO_LARGE', 'response_size'],
  ])('projects only the allowed discriminator %s', (code, classification) => {
    const error = new Error('wrapper secret', {
      cause: Object.assign(new Error('database secret'), {
        code, constraint: 'private_constraint', detail: 'private_row',
      }),
    });
    expect(readWorkshopFailurePhase(error)).toEqual({ classification, code });
  });

  it('classifies Zod failures without persisting issues or submitted content', () => {
    const parsed = z.string().safeParse({ confidential: 'private authored document' });
    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    expect(readWorkshopFailurePhase(parsed.error)).toEqual({
      classification: 'schema_validation',
    });
  });

  it('bounds cause traversal and ignores unknown code, name, message, SQL and getters', async () => {
    const readSensitive = vi.fn(() => { throw new Error('private getter failed'); });
    const error = Object.create(null) as Record<string, unknown>;
    Object.defineProperties(error, {
      code: { value: 'PRIVATE_USER_SUPPLIED_CODE' },
      cause: { value: error },
      name: { get: readSensitive },
      message: { get: readSensitive },
      sql: { get: readSensitive },
      constraint: { get: readSensitive },
      detail: { get: readSensitive },
    });

    await expect(runWorkshopFailurePhase('catalog_snapshot', async () => { throw error; }))
      .rejects.toBe(error);
    expect(readWorkshopFailurePhase(error)).toMatchObject({
      phase: 'catalog_snapshot', classification: 'unknown',
    });
    expect(readWorkshopFailurePhase(error)).not.toHaveProperty('code');
    expect(readSensitive).not.toHaveBeenCalled();

    let tooDeep: unknown = Object.assign(new Error('deep private value'), { code: '23505' });
    for (let depth = 0; depth < 5; depth += 1) {
      tooDeep = new Error('wrapper', { cause: tooDeep });
    }
    expect(readWorkshopFailurePhase(tooDeep)).toEqual({ classification: 'unknown' });
  });

  it('does not replace primitive throws', async () => {
    await expect(runWorkshopFailurePhase('request_decode', async () => { throw 'private'; }))
      .rejects.toBe('private');
    expect(readWorkshopFailurePhase('private')).toEqual({ classification: 'unknown' });
  });

  it('retains annotations through wrapped causes and an existing domain mapping', () => {
    const original = new Error('private response content');
    recordWorkshopFailurePhase(original, 'response_projection', 12);
    const wrapped = new Error('outcome unknown', { cause: original });
    recordWorkshopFailurePhase(wrapped, 'profile_mutation', 500);
    const mapped = new Error('mapped owner error');
    transferWorkshopFailurePhase(wrapped, mapped);

    expect(readWorkshopFailurePhase(wrapped)).toEqual(readWorkshopFailurePhase(original));
    expect(readWorkshopFailurePhase(mapped)).toEqual(readWorkshopFailurePhase(original));
  });

  it('merges safe diagnostics with owner identity without exposing original errors', () => {
    const error = Object.assign(new Error('postgres://user:secret@host/db'), {
      name: 'private SQL name', code: '23505', detail: 'private row',
    });
    try {
      runWorkshopFailurePhaseSync('validation_snapshot', () => { throw error; });
    } catch (caught) {
      expect(caught).toBe(error);
    }
    const failure = createSanitizedWorkshopFailure(error, 'cloudflare-worker',
      enrichWorkshopFailureContext(error, {
        ...context,
        errorProjection: { kind: 'ValidationRequestError', code: 'SERVICE_UNAVAILABLE' },
      }));
    expect(failure?.error).toMatchObject({
      kind: 'ValidationRequestError',
      code: 'SERVICE_UNAVAILABLE',
      phase: 'validation_snapshot',
      classification: 'database_constraint',
      durationMs: expect.any(Number),
    });
    expect(failure?.error).not.toHaveProperty('retryable');
    expect(JSON.stringify(failure)).not.toMatch(/postgres:|private|secret|SQL/u);
  });
});
