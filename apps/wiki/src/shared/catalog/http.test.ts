import { afterEach, describe, expect, it, vi } from 'vitest';
import { FAILURE_ID_HEADER, RAY_ID_HEADER } from '@daoyuan/monitoring/failure-reference';

import { fortuneDescriptionsCodec } from '@/features/fortune/contracts';
import { WIKI_CATALOG_PROJECTION_REVISION_HEADER, WIKI_CATALOG_RESPONSE_MAX_BYTES } from '@/shared/catalog/projection-contracts';
import {
  isRetryableWikiCatalogDataError,
  requestWikiCatalogAssetData,
  requestWikiCatalogData,
  WikiCatalogDataError,
} from './http';

const GENERATED_AT = '2026-07-16T11:36:40.000Z';
const REVISION = `sha256:${'a'.repeat(64)}`;
const DATA_IDENTITY = {
  sourceVersion: 'v52' as const,
  generatedAt: GENERATED_AT,
};
const IDENTITY = { sourceVersion: 'v52' as const, revision: REVISION };

function withRevision(response: Response, revision = REVISION): Response {
  response.headers.set(WIKI_CATALOG_PROJECTION_REVISION_HEADER, revision);
  return response;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Wiki catalog client-data HTTP boundary', () => {
  it('decodes unknown JSON and verifies immutable identity', async () => {
    const fetchMock = vi.fn(async () => withRevision(Response.json(
      fortuneDescriptionsCodec.encode({
        ...DATA_IDENTITY,
        descriptions: [{ id: 1, description: '大吉' }],
      }),
    )));
    vi.stubGlobal('fetch', fetchMock);

    await expect(requestWikiCatalogData(
      '/api/v1/catalog/v52/fortunes/descriptions?revision=current',
      fortuneDescriptionsCodec,
      IDENTITY,
    )).resolves.toEqual({
      ...DATA_IDENTITY,
      descriptions: [{ id: 1, description: '大吉' }],
    });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/catalog/v52/fortunes/descriptions?revision=current',
      {
        cache: 'force-cache',
        credentials: 'omit',
        headers: { Accept: 'application/json' },
      },
    );
  });

  it('uses the fingerprinted URL as static cache identity without hashing the body', async () => {
    const source = JSON.stringify(fortuneDescriptionsCodec.encode({
      ...DATA_IDENTITY,
      descriptions: [{ id: 1, description: '大吉' }],
    }));
    vi.stubGlobal('crypto', undefined);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(source, {
      headers: { 'Content-Type': 'application/json' },
    })));

    await expect(requestWikiCatalogAssetData(
      `/catalog.${REVISION.slice('sha256:'.length)}.json`,
      fortuneDescriptionsCodec,
      IDENTITY,
    )).resolves.toMatchObject(DATA_IDENTITY);

    vi.stubGlobal('fetch', vi.fn(async () => Response.json(
      fortuneDescriptionsCodec.encode({
        ...DATA_IDENTITY,
        sourceVersion: 'v51',
        descriptions: [],
      }),
    )));
    await expect(requestWikiCatalogAssetData(
      `/catalog.${REVISION.slice('sha256:'.length)}.json`,
      fortuneDescriptionsCodec,
      IDENTITY,
    )).rejects.toMatchObject({ kind: 'identity', status: 200 });
  });

  it('classifies network, HTTP, decode, and identity failures', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('offline');
    }));
    await expect(requestWikiCatalogData(
      '/catalog',
      fortuneDescriptionsCodec,
      IDENTITY,
    )).rejects.toMatchObject({ kind: 'network', reason: 'request-failed', stage: 'transport', status: null });

    const interruptedBody = new ReadableStream({
      start(controller) {
        controller.error(new TypeError('connection interrupted'));
      },
    });
    vi.stubGlobal('fetch', vi.fn(async () => withRevision(
      new Response(interruptedBody),
    )));
    const interruptedRequest = requestWikiCatalogData(
      '/catalog',
      fortuneDescriptionsCodec,
      IDENTITY,
    );
    await expect(interruptedRequest).rejects.toMatchObject({
      kind: 'network',
      reason: 'response-interrupted',
      stage: 'response',
      status: 200,
    });
    await expect(interruptedRequest).rejects.toSatisfy(
      isRetryableWikiCatalogDataError,
    );

    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 503 })));
    await expect(requestWikiCatalogData(
      '/catalog',
      fortuneDescriptionsCodec,
      IDENTITY,
    )).rejects.toMatchObject({ kind: 'http', status: 503 });

    vi.stubGlobal('fetch', vi.fn(async () => withRevision(
      Response.json({ value: 'invalid' }),
    )));
    await expect(requestWikiCatalogData(
      '/catalog',
      fortuneDescriptionsCodec,
      IDENTITY,
    )).rejects.toMatchObject({ kind: 'decode', status: 200 });

    vi.stubGlobal('fetch', vi.fn(async () => withRevision(new Response('{', {
      headers: { 'Content-Type': 'application/json' },
    }))));
    await expect(requestWikiCatalogData(
      '/catalog',
      fortuneDescriptionsCodec,
      IDENTITY,
    )).rejects.toMatchObject({ kind: 'decode', status: 200 });

    vi.stubGlobal('fetch', vi.fn(async () => withRevision(Response.json(
      fortuneDescriptionsCodec.encode({
        sourceVersion: 'v51',
        generatedAt: GENERATED_AT,
        descriptions: [],
      }),
    ))));
    await expect(requestWikiCatalogData(
      '/catalog',
      fortuneDescriptionsCodec,
      IDENTITY,
    )).rejects.toMatchObject({ kind: 'identity', status: 200 });

    vi.stubGlobal('fetch', vi.fn(async () => withRevision(Response.json(
      fortuneDescriptionsCodec.encode({
        ...DATA_IDENTITY,
        descriptions: [],
      }),
    ), `sha256:${'b'.repeat(64)}`)));
    await expect(requestWikiCatalogData(
      '/catalog',
      fortuneDescriptionsCodec,
      IDENTITY,
    )).rejects.toMatchObject({ kind: 'identity', status: 200 });

    vi.stubGlobal('fetch', vi.fn(async () => withRevision(Response.json(
      fortuneDescriptionsCodec.encode({
        sourceVersion: 'v52',
        generatedAt: '2026-07-17T11:36:40.000Z',
        descriptions: [],
      }),
    ))));
    await expect(requestWikiCatalogData(
      '/catalog',
      fortuneDescriptionsCodec,
      IDENTITY,
    )).resolves.toMatchObject({ sourceVersion: 'v52' });
  });

  it('accepts the browser byte budget and rejects declared or actual overflow', async () => {
    const data = {
      ...DATA_IDENTITY,
      descriptions: [{ id: 1, description: '大吉' }],
    };
    const source = JSON.stringify(fortuneDescriptionsCodec.encode(data));
    const atLimit = source + ' '.repeat(
      WIKI_CATALOG_RESPONSE_MAX_BYTES - new TextEncoder().encode(source).byteLength,
    );
    vi.stubGlobal('fetch', vi.fn(async () => withRevision(new Response(atLimit, {
      headers: { 'Content-Length': String(WIKI_CATALOG_RESPONSE_MAX_BYTES) },
    }))));
    await expect(requestWikiCatalogData(
      '/catalog',
      fortuneDescriptionsCodec,
      IDENTITY,
    )).resolves.toEqual(data);

    vi.stubGlobal('fetch', vi.fn(async () => withRevision(new Response(source, {
      headers: { 'Content-Length': String(WIKI_CATALOG_RESPONSE_MAX_BYTES + 1) },
    }))));
    await expect(requestWikiCatalogData(
      '/catalog',
      fortuneDescriptionsCodec,
      IDENTITY,
    )).rejects.toMatchObject({ reason: 'response-too-large', kind: 'decode', status: 200, workload: {
      declaredResponseBytes: WIKI_CATALOG_RESPONSE_MAX_BYTES + 1,
      responseByteLimit: WIKI_CATALOG_RESPONSE_MAX_BYTES,
    } });

    vi.stubGlobal('fetch', vi.fn(async () => withRevision(new Response(
      `${atLimit} `,
    ))));
    await expect(requestWikiCatalogData(
      '/catalog',
      fortuneDescriptionsCodec,
      IDENTITY,
    )).rejects.toMatchObject({ reason: 'response-too-large', kind: 'decode', status: 200, workload: {
      responseBytes: WIKI_CATALOG_RESPONSE_MAX_BYTES + 1,
      responseByteLimit: WIKI_CATALOG_RESPONSE_MAX_BYTES,
    } });
  });

  it.each([requestWikiCatalogData, requestWikiCatalogAssetData])('retains response size without contents when JSON decoding fails', async (request) => {
    const source = '{"description":"诊断内容"';
    const responseBytes = new TextEncoder().encode(source).byteLength;
    vi.stubGlobal('fetch', vi.fn(async () => withRevision(new Response(source, {
      headers: { 'Content-Length': String(responseBytes) },
    }))));
    const error: unknown = await request('/catalog', fortuneDescriptionsCodec, IDENTITY).catch((failure: unknown) => failure);
    expect(error).toMatchObject({
      kind: 'decode', cause: expect.any(SyntaxError),
      workload: { declaredResponseBytes: responseBytes, responseBytes, responseByteLimit: WIKI_CATALOG_RESPONSE_MAX_BYTES },
    });
    expect(JSON.stringify(error)).not.toContain(source);
  });

  it.each([
    ['HTTP', () => new Response(null, { status: 503 }), 'http'],
    ['decode', () => Response.json({ value: 'invalid' }), 'decode'],
  ])('keeps the server diagnostic ID and Ray ID of a failed %s asset read', async (_case, respond, kind) => {
    const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';
    const rayId = '8f2a1b3c4d5e6f70-SJC';
    vi.stubGlobal('fetch', vi.fn(async () => {
      const response = respond();
      response.headers.set(FAILURE_ID_HEADER, failureId);
      response.headers.set(RAY_ID_HEADER, rayId);
      return response;
    }));

    await expect(requestWikiCatalogAssetData(
      `/catalog.${REVISION.slice('sha256:'.length)}.json`,
      fortuneDescriptionsCodec,
      IDENTITY,
    )).rejects.toMatchObject({ kind, failureId, requestId: rayId });
  });

  it('exposes a stable typed error for feature-level recovery UI', () => {
    const error = new WikiCatalogDataError('identity-mismatch', 'mismatch', 200);
    expect(error).toMatchObject({
      name: 'WikiCatalogDataError',
      kind: 'identity',
      reason: 'identity-mismatch',
      status: 200,
      message: 'mismatch',
    });

    expect(isRetryableWikiCatalogDataError(
      new WikiCatalogDataError('request-failed', 'offline'),
    )).toBe(true);
    expect(isRetryableWikiCatalogDataError(
      new WikiCatalogDataError('http-status', 'unavailable', 503),
    )).toBe(true);
    expect(isRetryableWikiCatalogDataError(
      new WikiCatalogDataError('http-status', 'missing', 404),
    )).toBe(false);
    expect(isRetryableWikiCatalogDataError(error)).toBe(false);
    expect(isRetryableWikiCatalogDataError(
      new WikiCatalogDataError('response-not-json', 'invalid', 200),
    )).toBe(false);
  });
});
