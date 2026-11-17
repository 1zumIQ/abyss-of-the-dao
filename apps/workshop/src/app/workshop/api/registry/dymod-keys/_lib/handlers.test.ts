import { afterEach, describe, expect, it, vi } from 'vitest';

import { createSanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

import { readDymodPublicKeyRegistryDocument } from '@/platform/dymod-keys/public-key-registry';
import { WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES } from '@/platform/dymod-keys/signing-config';
import { MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES } from '@daoyuan/workshop-client/server/browser-json';

import { createWorkshopDymodKeyRegistryHttpHandlers } from './handlers';

const rfc8032PublicKey = Buffer.from(
  'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a',
  'hex',
).toString('base64url');

function registryJson(data: Readonly<Record<string, unknown>> = {
  trustDomain: 'preview',
  keys: {
    'preview-rfc8032-v1': {
      algorithm: 'Ed25519',
      format: 'raw',
      encoding: 'base64url',
      value: rfc8032PublicKey,
    },
  },
}): string {
  return JSON.stringify({ schemaVersion: 1, data });
}

function environment(
  overrides: Readonly<Record<string, string | undefined>> = {},
): Readonly<Record<string, string | undefined>> {
  return {
    DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
    DAOYUAN_ENVIRONMENT: 'preview',
    [WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.trustedPublicKeyRegistry]:
      registryJson(),
    ...overrides,
  };
}

function request(headers: HeadersInit = {}, query = ''): Request {
  return new Request(
    `https://daoyuan.example/workshop/api/registry/dymod-keys${query}`,
    { headers },
  );
}

const readCurrentPublishedKeyIds = async () => ['preview-rfc8032-v1'] as const;

describe('Workshop public .dymod key registry HTTP handlers', () => {
  it('returns exact canonical registry bytes with public CORS, browser revalidation, and a strong ETag', async () => {
    const configuredEnvironment = environment();
    const expected = readDymodPublicKeyRegistryDocument(configuredEnvironment);
    const handlers = createWorkshopDymodKeyRegistryHttpHandlers({
      environment: configuredEnvironment,
      publishedSigningKeyIdReader: readCurrentPublishedKeyIds,
    });

    const response = await handlers.get(request());

    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe(expected.canonicalJson);
    expect(response.headers.get('content-type')).toBe(
      'application/json; charset=utf-8',
    );
    expect(response.headers.get('content-length')).toBe(
      String(expected.bytes.byteLength),
    );
    expect(response.headers.get('etag')).toBe(expected.etag);
    expect(response.headers.get('cache-control')).toBe(
      'private, max-age=0, must-revalidate',
    );
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe(
      'no-store',
    );
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    expect(response.headers.get('access-control-expose-headers')).toBe('ETag');
    expect(response.headers.get('access-control-allow-credentials')).toBeNull();
  });

  it('fails closed when canonical JCS bytes exceed the shared browser ceiling', async () => {
    const document = readDymodPublicKeyRegistryDocument(environment());
    const canonicalJson = 'x'.repeat(MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES + 1);
    const handlers = createWorkshopDymodKeyRegistryHttpHandlers({
      environment: environment(),
      publishedSigningKeyIdReader: readCurrentPublishedKeyIds,
      readRegistry: () => ({
        ...document,
        canonicalJson,
        bytes: new TextEncoder().encode(canonicalJson),
      }),
    });

    const response = await handlers.get(request());

    expect(response.status).toBe(503);
    await expect(response.text()).resolves.toBe('');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it.each([
    ['the current strong tag', (etag: string) => etag],
    ['a weak equivalent', (etag: string) => `W/${etag}`],
    ['a validator list', (etag: string) => `"old", W/${etag}`],
    ['the wildcard', () => '*'],
  ])('returns an empty 304 for %s', async (_label, validator) => {
    const configuredEnvironment = environment();
    const expected = readDymodPublicKeyRegistryDocument(configuredEnvironment);
    const publishedSigningKeyIdReader = vi.fn(
      async (_trustDomain: string) => ['preview-rfc8032-v1'] as const,
    );
    const handlers = createWorkshopDymodKeyRegistryHttpHandlers({
      environment: configuredEnvironment,
      publishedSigningKeyIdReader,
    });

    const response = await handlers.get(request({
      'If-None-Match': validator(expected.etag),
    }));

    expect(response.status).toBe(304);
    await expect(response.text()).resolves.toBe('');
    expect(response.headers.get('etag')).toBe(expected.etag);
    expect(response.headers.get('cache-control')).toBe(
      'private, max-age=0, must-revalidate',
    );
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
    expect(response.headers.get('content-type')).toBeNull();
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    expect(response.headers.get('access-control-allow-credentials')).toBeNull();
    expect(publishedSigningKeyIdReader).toHaveBeenCalledWith('preview');
  });

  it('ignores malformed or non-matching validators and returns the current representation', async () => {
    const handlers = createWorkshopDymodKeyRegistryHttpHandlers({
      environment: environment(),
      publishedSigningKeyIdReader: readCurrentPublishedKeyIds,
    });

    expect((await handlers.get(request({
      'If-None-Match': 'W/"unterminated',
    }))).status)
      .toBe(200);
    expect((await handlers.get(request({
      'If-None-Match': '"other"',
    }))).status).toBe(200);
  });

  it('returns 404 before resolving any key configuration when the zone is disabled', async () => {
    const readRegistry = vi.fn(() => {
      throw new Error('public key configuration must not be read');
    });
    const publishedSigningKeyIdReader = vi.fn(async () => {
      throw new Error('database must not be read');
    });
    const handlers = createWorkshopDymodKeyRegistryHttpHandlers({
      environment: {
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'false',
        [WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.signingKeyring]:
          'private-key-marker',
      },
      publishedSigningKeyIdReader,
      readRegistry,
    });

    const response = await handlers.get(request());

    expect(response.status).toBe(404);
    await expect(response.text()).resolves.toBe('');
    expect(readRegistry).not.toHaveBeenCalled();
    expect(publishedSigningKeyIdReader).not.toHaveBeenCalled();
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
  });

  it.each([
    ['empty registry', registryJson({ trustDomain: 'preview', keys: {} })],
    ['duplicate public material', registryJson({
      trustDomain: 'preview',
      keys: {
        'preview-v1': {
          algorithm: 'Ed25519',
          format: 'raw',
          encoding: 'base64url',
          value: rfc8032PublicKey,
        },
        'preview-v1-alias': {
          algorithm: 'Ed25519',
          format: 'raw',
          encoding: 'base64url',
          value: rfc8032PublicKey,
        },
      },
    })],
    ['trust-domain mismatch', registryJson({
      trustDomain: 'production',
      keys: {
        'production-v1': {
          algorithm: 'Ed25519',
          format: 'raw',
          encoding: 'base64url',
          value: rfc8032PublicKey,
        },
      },
    })],
  ])('maps %s to a non-cacheable 503', async (_label, registry) => {
    const handlers = createWorkshopDymodKeyRegistryHttpHandlers({
      environment: environment({
        [WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.trustedPublicKeyRegistry]:
          registry,
      }),
      publishedSigningKeyIdReader: readCurrentPublishedKeyIds,
    });

    const response = await handlers.get(request());

    expect(response.status).toBe(503);
    await expect(response.text()).resolves.toBe('');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
    expect(response.headers.get('retry-after')).toBe('60');
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    expect(response.headers.get('access-control-allow-credentials')).toBeNull();
  });

  it('serves a cacheable credential-free CORS preflight without reading key configuration or published releases', () => {
    const readRegistry = vi.fn(() => {
      throw new Error('preflight must not read public key configuration');
    });
    const publishedSigningKeyIdReader = vi.fn(async () => {
      throw new Error('preflight must not initialize the database');
    });
    const handlers = createWorkshopDymodKeyRegistryHttpHandlers({
      environment: environment(),
      publishedSigningKeyIdReader,
      readRegistry,
    });

    const response = handlers.options(request());

    expect(response.status).toBe(204);
    expect(readRegistry).not.toHaveBeenCalled();
    expect(publishedSigningKeyIdReader).not.toHaveBeenCalled();
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    expect(response.headers.get('access-control-allow-headers')).toBe(
      'If-None-Match',
    );
    expect(response.headers.get('access-control-max-age')).toBe('86400');
    expect(response.headers.get('access-control-allow-credentials')).toBeNull();
  });

  it('rejects query-shaped cache variants without reading the registry', async () => {
    const readRegistry = vi.fn(() => readDymodPublicKeyRegistryDocument(
      environment(),
    ));
    const publishedSigningKeyIdReader = vi.fn(readCurrentPublishedKeyIds);
    const handlers = createWorkshopDymodKeyRegistryHttpHandlers({
      environment: environment(),
      publishedSigningKeyIdReader,
      readRegistry,
    });

    const response = await handlers.get(request({}, '?unexpected='));

    expect(response.status).toBe(400);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(readRegistry).not.toHaveBeenCalled();
    expect(publishedSigningKeyIdReader).not.toHaveBeenCalled();
  });

  it('serves the registry when every published signing key remains trusted', async () => {
    const secondPublicKey = Buffer.alloc(32, 1).toString('base64url');
    const configuredEnvironment = environment({
      [WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.trustedPublicKeyRegistry]:
        registryJson({
          trustDomain: 'preview',
          keys: {
            'preview-rfc8032-v1': {
              algorithm: 'Ed25519',
              format: 'raw',
              encoding: 'base64url',
              value: rfc8032PublicKey,
            },
            'preview-historical-v1': {
              algorithm: 'Ed25519',
              format: 'raw',
              encoding: 'base64url',
              value: secondPublicKey,
            },
          },
        }),
    });
    const publishedSigningKeyIdReader = vi.fn(async (_trustDomain: string) => [
      'preview-historical-v1',
      'preview-rfc8032-v1',
    ]);
    const handlers = createWorkshopDymodKeyRegistryHttpHandlers({
      environment: configuredEnvironment,
      publishedSigningKeyIdReader,
    });

    const response = await handlers.get(request());

    expect(response.status).toBe(200);
    expect(publishedSigningKeyIdReader).toHaveBeenCalledWith('preview');
  });

  it('fails closed without exposing a published key omitted from public config', async () => {
    const missingKeyId = 'preview-retired-but-published-v1';
    const handlers = createWorkshopDymodKeyRegistryHttpHandlers({
      environment: environment(),
      publishedSigningKeyIdReader: async () => [missingKeyId],
    });

    const response = await handlers.get(request());

    expect(response.status).toBe(503);
    await expect(response.text()).resolves.toBe('');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('retry-after')).toBe('60');
  });

  it('runs the append-only preflight before honoring a matching ETag', async () => {
    const configuredEnvironment = environment();
    const expected = readDymodPublicKeyRegistryDocument(configuredEnvironment);
    const handlers = createWorkshopDymodKeyRegistryHttpHandlers({
      environment: configuredEnvironment,
      publishedSigningKeyIdReader: async () => [
        'preview-retired-but-published-v1',
      ],
    });

    const response = await handlers.get(request({
      'If-None-Match': expected.etag,
    }));

    expect(response.status).toBe(503);
    await expect(response.text()).resolves.toBe('');
    expect(response.headers.get('etag')).toBeNull();
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('never reads the private signing keyring while serving public keys', async () => {
    const accessed = new Set<PropertyKey>();
    const guardedEnvironment = new Proxy(environment({
      [WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.signingKeyring]:
        'private-key-marker',
    }), {
      get(target, property, receiver) {
        accessed.add(property);
        if (property === WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.signingKeyring) {
          throw new Error('public endpoint must not read the signing keyring');
        }
        return Reflect.get(target, property, receiver) as string | undefined;
      },
      ownKeys() {
        throw new Error('public endpoint must not enumerate environment secrets');
      },
    });
    const handlers = createWorkshopDymodKeyRegistryHttpHandlers({
      environment: guardedEnvironment,
      publishedSigningKeyIdReader: readCurrentPublishedKeyIds,
    });

    expect((await handlers.get(request())).status).toBe(200);
    expect(accessed).not.toContain(
      WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.signingKeyring,
    );
  });
});

afterEach(() => {
  installWorkshopFailureReporter(() => undefined);
});

it('correlates a published-key read failure with one sanitized report', async () => {
  const events: SanitizedWorkshopFailure[] = [];
  installWorkshopFailureReporter((error, context) => {
    const event = createSanitizedWorkshopFailure(error, 'cloudflare-worker', context);
    if (event) events.push(event);
    return event;
  });
  const handlers = createWorkshopDymodKeyRegistryHttpHandlers({
    environment: environment(),
    publishedSigningKeyIdReader: async () => {
      throw new Error('private published-key provider detail');
    },
  });

  const response = await handlers.get(request());

  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({
    boundary: 'http', subsystem: 'registry', operation: 'read_dymod_key_registry', method: 'GET', httpStatus: 503,
  });
  expect(response.headers.get('X-Workshop-Failure-Id')).toBe(events[0]?.failureId);
  expect(response.status).toBe(503);
  expect(response.body).toBeNull();
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
  expect(response.headers.get('retry-after')).toBe('60');
  expect(response.headers.get('access-control-allow-origin')).toBe('*');
  expect(response.headers.get('access-control-expose-headers')).toBe('ETag');
  expect(JSON.stringify({ events, headers: [...response.headers] })).not.toContain('private published-key provider detail');
});
