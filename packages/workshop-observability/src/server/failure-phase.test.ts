import { afterEach, describe, expect, it, vi } from 'vitest';
import * as z from 'zod';

import {
  createSanitizedWorkshopFailure,
  sanitizeWorkshopSentryEvent,
  workshopFailureFingerprint,
} from '@daoyuan/workshop-observability/failure';
import type { WorkshopFailureContext } from '@daoyuan/workshop-observability/failure/contract';
import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';
import { recordFailurePhase, runFailurePhase, runFailurePhaseSync, transferFailurePhase } from '@daoyuan/monitoring/failure-phase';
import { recordFailureRun } from '@daoyuan/effect-kit/failure-run';
import { enrichWorkshopFailureContext, readWorkshopFailurePhase } from './failure-phase';

afterEach(() => vi.restoreAllMocks());

const context: WorkshopFailureContext = {
  boundary: 'http',
  subsystem: 'validation',
  operation: 'validate_draft',
  httpStatus: 503,
  httpCode: 'SERVICE_UNAVAILABLE',
};

describe('Workshop failure phase diagnostics', () => {
  it('names the stage from the Effect spans an error left Effect with, outside the projection', () => {
    const error = new Error('lease expired');
    recordFailureRun(error, { kind: 'failure', spans: ['registry.read-lease', 'registry.publish'] });

    const enriched = enrichWorkshopFailureContext(error, context);
    expect(enriched.stage).toBe('registry.read-lease');
    expect(enriched.errorProjection).toBeUndefined();
  });

  it('keeps the fingerprint and projection of a failure whose stage only a span names', () => {
    const plain = new TypeError('unexpected shape');
    const named = new TypeError('unexpected shape');
    recordFailureRun(named, { kind: 'failure', spans: ['registry.list_packages'] });
    const record = (error: unknown) => createSanitizedWorkshopFailure(
      error, 'cloudflare-worker', enrichWorkshopFailureContext(error, context), 'production',
    )!;

    const before = record(plain);
    const after = record(named);

    expect(after.error).toEqual(before.error);
    expect(workshopFailureFingerprint(after)).toEqual(workshopFailureFingerprint(before));
    expect(after.stage).toBe('registry.list_packages');
    const event = sanitizeWorkshopSentryEvent({ type: undefined, contexts: { workshop: after } }, {});
    expect(event?.tags).toMatchObject({ 'daoyuan.stage': 'registry.list_packages' });
    expect(event?.tags).not.toHaveProperty('workshop.stage');
  });

  it('lets an owner-recorded phase name the stage and the fingerprint over a span', () => {
    const error = new Error('lease expired');
    recordFailurePhase(error, 'registry_current_read', 4);
    recordFailureRun(error, { kind: 'failure', spans: ['registry.read-lease'] });

    const enriched = enrichWorkshopFailureContext(error, context);
    expect(enriched.stage).toBeUndefined();
    expect(enriched.errorProjection).toMatchObject({ phase: 'registry_current_read' });
  });

  it('preserves the thrown object and deepest phase with its elapsed time', async () => {
    const error = Object.freeze(Object.assign(new Error('private SQL and credentials'), {
      code: '23505',
    }));
    const readings = [100, 103, 120, 140];
    const now = () => readings.shift()!;

    await expect(runFailurePhase('runtime_initialization', () => (
      runFailurePhase('validation_snapshot', async () => { throw error; }, now)
    ), now)).rejects.toBe(error);
    expect(readWorkshopFailurePhase(error)).toEqual({
      phase: 'validation_snapshot',
      durationMs: 17,
      classification: 'database_constraint',
      code: '23505',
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

  it('classifies runtime flags without inspecting the error payload', () => {
    const ownKeys = vi.fn(() => []);
    const error = Object.assign(new Error('overloaded'), {
      overloaded: true, details: new Proxy({}, { ownKeys }),
    });

    expect(readWorkshopFailurePhase(error)).toMatchObject({ classification: 'provider_capacity' });
    expect(ownKeys).not.toHaveBeenCalled();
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

    await expect(runFailurePhase('catalog_snapshot', async () => { throw error; }))
      .rejects.toBe(error);
    expect(readWorkshopFailurePhase(error)).toMatchObject({
      phase: 'catalog_snapshot', classification: 'unknown',
    });
    expect(readWorkshopFailurePhase(error)).not.toHaveProperty('code');
    expect(readSensitive).not.toHaveBeenCalled();

    let deepest: unknown = Object.assign(new Error('deep private value'), { code: '23505' });
    for (let depth = 0; depth < REPORTED_FAILURE_LIMITS.causes; depth += 1) {
      deepest = new Error('wrapper', { cause: deepest });
    }
    expect(readWorkshopFailurePhase(deepest)).toEqual({ classification: 'database_constraint', code: '23505' });
    const tooDeep = new Error('wrapper', { cause: deepest });
    expect(readWorkshopFailurePhase(tooDeep)).toEqual({ classification: 'unknown' });
  });

  it('classifies a failure by its cause when an outer error refuses to be inspected', () => {
    const serialization = Object.assign(new Error('could not serialize access'), { code: '40001' });
    const hostile = new Proxy(new Error('wrapper', { cause: serialization }), {
      getOwnPropertyDescriptor(target, key) {
        if (key === 'code') throw new TypeError('descriptor trap');
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
    });
    expect(readWorkshopFailurePhase(hostile)).toEqual({ classification: 'database_serialization', code: '40001' });
  });

  it('retains annotations through wrapped causes and an existing domain mapping', () => {
    const original = new Error('private response content');
    recordFailurePhase(original, 'response_projection', 12);
    const wrapped = new Error('outcome unknown', { cause: original });
    recordFailurePhase(wrapped, 'profile_mutation', 500);
    const mapped = new Error('mapped owner error');
    transferFailurePhase(wrapped, mapped);

    expect(readWorkshopFailurePhase(wrapped)).toEqual(readWorkshopFailurePhase(original));
    expect(readWorkshopFailurePhase(mapped)).toEqual(readWorkshopFailurePhase(original));
  });

  it('merges diagnostics with owner identity in a projection of labels, not the original error', () => {
    const privateDetail = 'workshop-database-detail-test-sentinel';
    const error = Object.assign(new Error(`postgres://user:${privateDetail}@host/db`), {
      name: privateDetail, code: '23505', detail: privateDetail,
    });
    try {
      runFailurePhaseSync('validation_snapshot', () => { throw error; });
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
    expect(JSON.stringify(failure)).not.toContain(privateDetail);
  });

  it('classifies documented runtime flags when no allowlisted code is present', () => {
    const overloaded = Object.assign(new Error('private Durable Object payload'), {
      overloaded: true, retryable: false, remote: true,
    });
    expect(readWorkshopFailurePhase(new Error('mapped', { cause: overloaded })))
      .toEqual({ classification: 'provider_capacity', retryable: false });
    expect(readWorkshopFailurePhase(Object.assign(new Error('x'), { retryable: true })))
      .toEqual({ classification: 'provider_transient', retryable: true });
    expect(readWorkshopFailurePhase(new DOMException('client went away', 'AbortError')))
      .toEqual({ classification: 'cancelled' });
    const failure = createSanitizedWorkshopFailure(overloaded, 'cloudflare-worker',
      enrichWorkshopFailureContext(overloaded, context));
    expect(failure?.error).toEqual({
      kind: 'UnknownFailure', classification: 'provider_capacity', retryable: false,
    });
  });
});
