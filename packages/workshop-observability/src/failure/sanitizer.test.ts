import { describe, expect, it } from 'vitest';

import { failureLabel } from '@daoyuan/monitoring/failure-facts';

import { sanitizedWorkshopFailureSchema } from './contract';
import {
  createSanitizedWorkshopFailure,
  normalizeSanitizedWorkshopError,
  projectWorkshopError,
} from './sanitizer';

describe('Workshop failure sanitizer', () => {
  it('preserves optional stage duration and rejects invalid timing values', () => {
    const historical = { kind: 'ArtifactDownloadStepError', phase: 'counting' };
    expect(normalizeSanitizedWorkshopError(historical)).toEqual(historical);
    expect(normalizeSanitizedWorkshopError({ ...historical, durationMs: 2_003 }))
      .toEqual({ ...historical, durationMs: 2_003 });
    for (const durationMs of [-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(normalizeSanitizedWorkshopError({ ...historical, durationMs })).toBeNull();
    }
  });

  it('keeps a refusing guard, host facts and write outcomes only as bounded labels', () => {
    const refusal = {
      kind: 'WorkshopTavernFailure', reason: 'conflict-target-changed',
      origin: 'settings-save-indeterminate', checkpoint: 'settings-admission',
      hostOperation: 'checkSettingsWrites', hostRelease: 'scripts-2026.12.20', durationMs: 1, budgetMs: 30_000,
      writes: [{ target: 'managed-worldbook', outcome: 'unknown', elapsedMs: 11_826 }],
    };
    expect(normalizeSanitizedWorkshopError(refusal)).toEqual(refusal);
    // Tavern content in place of a label, or an unbounded write list, fails the whole projection.
    for (const invalid of [
      { ...refusal, origin: 'Private Character' },
      { ...refusal, hostOperation: 'read Private Worldbook' },
      { ...refusal, writes: [{ target: 'managed-worldbook', outcome: 'unknown', elapsedMs: 1, name: 'Private Worldbook' }] },
      { ...refusal, writes: Array.from({ length: 17 }, () => refusal.writes[0]) },
      { ...refusal, budgetMs: 0 },
    ]) {
      expect(normalizeSanitizedWorkshopError(invalid)).toBeNull();
    }
  });

  it('treats raw errors as unknown without reading diagnostic fields or causes', () => {
    const cause = Object.assign(new Error('credential=secret'), {
      name: 'WorkshopDatabaseConfigurationError',
      code: 'WORKSHOP_DATABASE_CONFIGURATION_INVALID',
      variableName: 'SECRET_TOKEN',
    });
    const error = Object.assign(new Error('private provider detail', { cause }), {
      name: 'WorkshopR2ConfigurationError',
      code: 'ATTACKER_CONTROLLED',
      headers: { authorization: 'Bearer secret' },
    });

    const projected = projectWorkshopError(error);
    expect(projected).toEqual({ kind: 'UnknownFailure' });
    expect(JSON.stringify(projected)).not.toMatch(
      /credential|secret|ATTACKER|authorization/u,
    );
  });

  it('fails closed for cyclic, forged, and prototype-spoofing inputs', () => {
    const forged = {
      name: 'WorkshopR2ConfigurationError',
      code: 'ATTACKER_CONTROLLED',
      variableName: 'SECRET_TOKEN',
    };
    const hostile = new Proxy(forged, {
      getPrototypeOf: () => Error.prototype,
      get: (_target, property) => property === 'cause' ? undefined : 'secret',
    });

    expect(projectWorkshopError(hostile)).toEqual({ kind: 'UnknownFailure' });
    expect(projectWorkshopError(forged)).toEqual({ kind: 'UnknownFailure' });
  });

  it('projects a tagged error by its tag, reason and code', () => {
    const error = Object.assign(new Error('private detail'), {
      _tag: 'ScheduledTriggerUnknown',
      reason: 'cron-not-configured',
      cron: '0 0 * * *',
    });

    expect(projectWorkshopError(error)).toEqual({ kind: 'ScheduledTriggerUnknown', reason: 'cron-not-configured' });
  });

  it('writes only an explicitly sanitized owner projection', () => {
    const failure = createSanitizedWorkshopFailure(
      new Error('private'),
      'cloudflare-worker',
      {
        boundary: 'http',
        subsystem: 'assets',
        operation: 'generate_upload_token',
        httpStatus: 503,
        httpCode: 'SERVICE_UNAVAILABLE',
        errorProjection: {
          kind: 'WorkshopBlobProtocolError',
          code: 'WORKSHOP_BLOB_PROTOCOL_INVALID',
          classification: 'policy',
          providerStatus: 503,
        },
      },
    );

    expect(failure).toMatchObject({
      schemaVersion: 1,
      event: 'workshop.failure',
      level: 'error',
      runtime: 'cloudflare-worker',
      operation: 'generate_upload_token',
      error: {
        kind: 'WorkshopBlobProtocolError',
        code: 'WORKSHOP_BLOB_PROTOCOL_INVALID',
        classification: 'policy',
        providerStatus: 503,
      },
    });
    expect(sanitizedWorkshopFailureSchema.safeParse({
      ...failure,
      message: 'must not pass',
    }).success).toBe(false);
  });

  it('drops an invalid owner projection instead of falling back to raw fields', () => {
    expect(createSanitizedWorkshopFailure(
      Object.assign(new Error('private'), { code: 'SAFE_LOOKING' }),
      'next-node',
      {
        boundary: 'http',
        subsystem: 'assets',
        operation: 'generate_upload_token',
        errorProjection: {
          kind: 'WorkshopBlobProtocolError',
          variableName: 'not a safe label',
        },
      },
    )).toBeNull();
  });

  it.each([100, 599])('accepts downstream provider status %i', (providerStatus) => {
    expect(normalizeSanitizedWorkshopError({
      kind: 'WorkshopProviderError',
      providerStatus,
    })).toEqual({ kind: 'WorkshopProviderError', providerStatus });
  });

  it.each([99, 600, 100.5])(
    'rejects invalid downstream provider status %i',
    (providerStatus) => {
      expect(normalizeSanitizedWorkshopError({
        kind: 'WorkshopProviderError',
        providerStatus,
      })).toBeNull();
    },
  );

  it('enforces the cause depth before recursive schema parsing', () => {
    const accepted = { kind: 'Layer0' } as Record<string, unknown>;
    let cursor = accepted;
    for (let index = 1; index <= 4; index += 1) {
      const cause = { kind: `Layer${index}` };
      cursor.cause = cause;
      cursor = cause;
    }
    expect(normalizeSanitizedWorkshopError(accepted)).not.toBeNull();

    cursor.cause = { kind: 'Layer5' };
    expect(normalizeSanitizedWorkshopError(accepted)).toBeNull();

    let excessivelyDeep: Record<string, unknown> = { kind: 'Leaf' };
    for (let index = 0; index < 10_000; index += 1) {
      excessivelyDeep = { kind: 'Layer', cause: excessivelyDeep };
    }
    expect(normalizeSanitizedWorkshopError(excessivelyDeep)).toBeNull();
  });
});

describe('Workshop failure counters', () => {
  it('keeps bounded label counters and rejects unbounded ones', () => {
    expect(normalizeSanitizedWorkshopError({
      kind: 'client-profile-watermark',
      counters: { releases: 600, entries: 9_000 },
    })).toEqual({
      kind: 'client-profile-watermark',
      counters: { releases: 600, entries: 9_000 },
    });

    const tooMany = Object.fromEntries(Array.from(
      { length: 17 },
      (_, index) => [`budget_${index}`, index],
    ));
    expect(normalizeSanitizedWorkshopError({ kind: 'watermark', counters: tooMany }))
      .toBeNull();
    expect(normalizeSanitizedWorkshopError({
      kind: 'watermark',
      counters: { 'not a label': 1 },
    })).toBeNull();
  });
});

describe('Workshop failure labels', () => {
  it.each(['a', 'run_step', 'HTTP:503', 'x'.repeat(128)])('records a label an error may state: %s', (reason) => {
    expect(failureLabel(reason)).toBe(reason);
    expect(sanitizedWorkshopFailureSchema.shape.operation.safeParse(reason).success).toBe(true);
  });

  it.each(['', 'free text', 'x'.repeat(129)])('refuses what no error may state: %j', (reason) => {
    expect(failureLabel(reason)).toBeUndefined();
    expect(sanitizedWorkshopFailureSchema.shape.operation.safeParse(reason).success).toBe(false);
  });
});
