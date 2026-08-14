import { describe, expect, it } from 'vitest';

import {
  deleteWorkshopRebaselineCloudflareBucketObjects,
  probeWorkshopRebaselineCloudflareBucketWrite,
  readWorkshopRebaselineCloudflareBucketInventory,
} from './rebaseline-cloudflare';
import { WorkshopRebaselineError } from './rebaseline-errors';

function jsonResponse(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

describe('Workshop rebaseline Cloudflare R2 inventory', () => {
  it('accepts a complete single-page response without result_info', async () => {
    const inventory = await readWorkshopRebaselineCloudflareBucketInventory(
      'a'.repeat(32),
      'token',
      'daoyuan-workshop-preview-public',
      async () => jsonResponse({
        success: true,
        result: [{ key: 'packages/a', size: 3 }],
      }),
    );

    expect(inventory).toMatchObject({
      objectCount: 1,
      totalBytes: 3,
      objects: [{ key: 'packages/a', size: 3 }],
    });
  });

  it('follows every cursor and returns a stable sorted inventory', async () => {
    const observedUrls: string[] = [];
    const inventory = await readWorkshopRebaselineCloudflareBucketInventory(
      'a'.repeat(32),
      'token',
      'daoyuan-workshop-preview-public',
      async (input) => {
        const url = new URL(input.toString());
        observedUrls.push(url.toString());
        if (url.searchParams.get('cursor') === null) {
          return jsonResponse({
            success: true,
            result: [{ key: 'packages/z', size: 7 }],
            result_info: { is_truncated: true, cursor: 'next-page' },
          });
        }
        return jsonResponse({
          success: true,
          result: [
            { key: 'packages/b', size: 5 },
            { key: 'packages/a', size: 3 },
          ],
          result_info: { is_truncated: false },
        });
      },
    );

    expect(observedUrls).toEqual([
      expect.stringContaining('per_page=1000'),
      expect.stringContaining('cursor=next-page'),
    ]);
    expect(inventory).toEqual({
      name: 'daoyuan-workshop-preview-public',
      objectCount: 3,
      totalBytes: 15,
      inventorySha256: expect.stringMatching(/^[0-9a-f]{64}$/u),
      objects: [
        { key: 'packages/a', size: 3 },
        { key: 'packages/b', size: 5 },
        { key: 'packages/z', size: 7 },
      ],
    });
  });

  it('rejects duplicate keys across pages instead of authorizing ambiguity', async () => {
    await expect(readWorkshopRebaselineCloudflareBucketInventory(
      'a'.repeat(32),
      'token',
      'daoyuan-workshop-preview-private',
      async (input) => {
        const cursor = new URL(input.toString()).searchParams.get('cursor');
        return jsonResponse({
          success: true,
          result: [{ key: 'quarantine/item', size: 1 }],
          result_info: cursor === null
            ? { is_truncated: true, cursor: 'again' }
            : { is_truncated: false },
        });
      },
    )).rejects.toThrow(
      'Workshop Cloudflare R2 inventory contains a duplicate key',
    );
  });

  it('reports provider HTTP failures without exposing the response body', async () => {
    const failure = await readWorkshopRebaselineCloudflareBucketInventory(
      'a'.repeat(32),
      'token',
      'daoyuan-workshop-preview-public',
      async () => new Response(JSON.stringify({ secret: 'do-not-expose' }), {
        status: 503,
        headers: { 'content-type': 'application/json' },
      }),
    ).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(WorkshopRebaselineError);
    expect(failure).toMatchObject({
      code: 'CLOUDFLARE_PROVIDER_HTTP_FAILED',
      stage: 'CLOUDFLARE_PROVIDER_REQUEST_FAILED',
      causeCodes: ['CLOUDFLARE_HTTP_503'],
    });
    expect(String(failure)).not.toContain('do-not-expose');
  });

  it('retains malformed provider JSON as a native cause', async () => {
    const parseError = await readWorkshopRebaselineCloudflareBucketInventory(
      'a'.repeat(32),
      'token',
      'daoyuan-workshop-preview-public',
      async () => new Response('{', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    ).catch((error: unknown) => error);

    expect(parseError).toBeInstanceOf(WorkshopRebaselineError);
    expect(parseError).toMatchObject({
      code: 'CLOUDFLARE_RESPONSE_JSON_INVALID',
      stage: 'CLOUDFLARE_PROVIDER_REQUEST_FAILED',
      causeCodes: ['CLOUDFLARE_HTTP_200'],
      cause: expect.any(SyntaxError),
    });
  });

  it('deletes only the enumerated keys and preserves literal path separators', async () => {
    const requests: readonly Request[] = [];
    const observed: Request[] = requests as Request[];
    const key = 'workshop-static/registry/v1/indexes/empty index.json';
    const result = await deleteWorkshopRebaselineCloudflareBucketObjects({
      accountId: 'a'.repeat(32),
      apiToken: 'token',
      inventory: {
        name: 'daoyuan-workshop-preview-public',
        objectCount: 1,
        totalBytes: 3,
        inventorySha256: 'b'.repeat(64),
        objects: [{ key, size: 3 }],
      },
    }, async (input, init) => {
      const request = new Request(input, init);
      observed.push(request);
      return jsonResponse({ success: true, result: { key } });
    });

    expect(result).toEqual({ deletedObjectCount: 1 });
    expect(observed).toHaveLength(1);
    expect(observed[0]?.method).toBe('DELETE');
    expect(observed[0]?.url).toContain(
      '/objects/workshop-static/registry/v1/indexes/empty%20index.json',
    );
  });

  it('rejects ambiguous dot-segment object keys before deletion', async () => {
    await expect(deleteWorkshopRebaselineCloudflareBucketObjects({
      accountId: 'a'.repeat(32),
      apiToken: 'token',
      inventory: {
        name: 'daoyuan-workshop-preview-public',
        objectCount: 1,
        totalBytes: 1,
        inventorySha256: 'b'.repeat(64),
        objects: [{ key: 'indexes/../unexpected', size: 1 }],
      },
    }, async () => jsonResponse({ success: true, result: {} })))
      .rejects.toThrow('Workshop Cloudflare R2 object key is unsafe');
  });

  it('proves write permission with an observed upload and exact cleanup', async () => {
    const objects = new Map<string, number>([['existing/object', 7]]);
    const methods: string[] = [];
    await probeWorkshopRebaselineCloudflareBucketWrite({
      accountId: 'a'.repeat(32),
      apiToken: 'token',
      bucketName: 'daoyuan-workshop-preview-private',
      objectKey: 'workshop-rebaseline/probes/operation.bin',
      byteLength: 32,
    }, async (input, init) => {
      const request = new Request(input, init);
      methods.push(request.method);
      const marker = '/objects/';
      const markerIndex = new URL(request.url).pathname.indexOf(marker);
      if (markerIndex === -1) {
        return jsonResponse({
          success: true,
          result: [...objects].map(([key, size]) => ({ key, size })),
        });
      }
      const key = decodeURIComponent(
        new URL(request.url).pathname.slice(markerIndex + marker.length),
      );
      if (request.method === 'PUT') {
        const size = (await request.arrayBuffer()).byteLength;
        objects.set(key, size);
        return jsonResponse({
          success: true,
          result: { key, size: String(size) },
        });
      }
      objects.delete(key);
      return jsonResponse({ success: true, result: { key } });
    });

    expect(methods).toEqual(['GET', 'PUT', 'GET', 'DELETE', 'GET']);
    expect([...objects]).toEqual([['existing/object', 7]]);
  });
});
