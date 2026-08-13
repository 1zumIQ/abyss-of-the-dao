import { describe, expect, it } from 'vitest';

import {
  sanitizedWorkshopFailureSchema,
} from './contract';
import {
  createSanitizedWorkshopFailure,
  projectWorkshopError,
} from './sanitizer';

describe('Workshop failure sanitizer', () => {
  it('projects only audited operational fields', () => {
    const cause = Object.assign(new Error('credential=secret'), {
      name: 'WorkshopDatabaseConfigurationError',
      code: 'WORKSHOP_DATABASE_CONFIGURATION_INVALID',
      environment: 'preview',
      variableName: 'WORKSHOP_DATABASE',
      url: 'https://secret.example/path?token=secret',
      headers: { authorization: 'Bearer secret' },
    });
    const error = Object.assign(new Error('do not serialize this message'), {
      name: 'WorkshopR2ConfigurationError',
      code: 'WORKSHOP_BLOB_PROVIDER_CONFIGURATION_INVALID',
      variableName: 'DAOYUAN_WORKSHOP_R2_SECRET_ACCESS_KEY',
      cause,
      metadata: { pathname: 'private/path' },
    });

    expect(projectWorkshopError(error)).toEqual({
      kind: 'WorkshopR2ConfigurationError',
      code: 'WORKSHOP_BLOB_PROVIDER_CONFIGURATION_INVALID',
      variableName: 'DAOYUAN_WORKSHOP_R2_SECRET_ACCESS_KEY',
      cause: {
        kind: 'WorkshopDatabaseConfigurationError',
        code: 'WORKSHOP_DATABASE_CONFIGURATION_INVALID',
        environment: 'preview',
        variableName: 'WORKSHOP_DATABASE',
      },
    });
    expect(JSON.stringify(projectWorkshopError(error))).not.toMatch(
      /secret\.example|Bearer|private\/path|do not serialize/u,
    );
  });

  it('fails closed for unknown, cyclic, proxy, and throwing getter inputs', () => {
    const cyclic = Object.assign(new Error('private'), {
      name: 'WorkshopImageError',
    }) as Error & { cause?: unknown };
    cyclic.cause = cyclic;
    const hostile = new Proxy(cyclic, {
      get(_target, property) {
        if (property === 'name') return 'WorkshopImageError';
        if (property === 'cause') return cyclic;
        throw new Error('getter secret');
      },
    });

    expect(projectWorkshopError(new Error('private'))).toEqual({
      kind: 'UnknownFailure',
    });
    expect(() => projectWorkshopError(hostile)).not.toThrow();
    expect(projectWorkshopError(hostile)).toEqual({
      kind: 'WorkshopImageError',
      cause: {
        kind: 'WorkshopImageError',
        cause: { kind: 'CircularErrorCause' },
      },
    });
  });

  it('writes only the strict current schema', () => {
    const failure = createSanitizedWorkshopFailure(
      Object.assign(new Error('private'), {
        name: 'WorkshopImageAssetRuntimeConfigurationError',
        code: 'WORKSHOP_IMAGE_ASSET_RUNTIME_CONFIGURATION_INVALID',
        variableName: 'PUBLIC_SITE_ORIGIN',
      }),
      'cloudflare-worker',
      {
        boundary: 'http',
        subsystem: 'assets',
        operation: 'generate_upload_token',
        httpStatus: 503,
        httpCode: 'SERVICE_UNAVAILABLE',
      },
    );

    expect(failure).toMatchObject({
      schemaVersion: 1,
      event: 'workshop.failure',
      level: 'error',
      runtime: 'cloudflare-worker',
      operation: 'generate_upload_token',
      error: {
        kind: 'WorkshopImageAssetRuntimeConfigurationError',
        variableName: 'PUBLIC_SITE_ORIGIN',
      },
    });
    expect(sanitizedWorkshopFailureSchema.safeParse({
      ...failure,
      message: 'must not pass',
    }).success).toBe(false);
  });

  it('maps audited protocol boundaries to a safe classification', () => {
    const error = Object.assign(new Error('private policy detail'), {
      name: 'WorkshopBlobProtocolError',
      code: 'WORKSHOP_BLOB_PROTOCOL_INVALID',
      boundary: 'policy',
    });

    expect(projectWorkshopError(error)).toEqual({
      kind: 'WorkshopBlobProtocolError',
      code: 'WORKSHOP_BLOB_PROTOCOL_INVALID',
      classification: 'policy',
    });
  });
});
