import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeTestRunner } from '@daoyuan/effect-kit/testing';

import { createCloudflareClient, resolveStorageTarget } from './cloudflare';
import { runPromise } from '@daoyuan/effect-kit/run';

const repositoryRoot = resolve(import.meta.dirname, '../../..');
const accountId = 'a'.repeat(32);

function client(responses: Record<string, unknown>, requests: Request[] = []) {
  return createCloudflareClient({
    accountId,
    apiToken: 'test-token',
    async fetch(input, init) {
      const request = new Request(input, init);
      requests.push(request);
      const url = new URL(request.url);
      const body = responses[`${request.method} ${url.pathname}${url.search}`];
      return body === undefined
        ? Response.json({ success: false, errors: [{ code: 10007, message: 'not found' }] }, { status: 404 })
        : Response.json(body);
    },
  });
}

const base = `/client/v4/accounts/${accountId}`;

describe('Response Store retention Cloudflare adapter', () => {
  it('reads the checked-in Worker and cache bucket of every deployed app', async () => {
    await expect(Promise.all([
      runPromise(resolveStorageTarget(repositoryRoot, 'wiki', 'production')),
      runPromise(resolveStorageTarget(repositoryRoot, 'wiki', 'preview')),
      runPromise(resolveStorageTarget(repositoryRoot, 'workshop', 'production')),
      runPromise(resolveStorageTarget(repositoryRoot, 'workshop', 'preview')),
    ])).resolves.toEqual([
      { worker: 'daoyuan-wiki', bucket: 'daoyuan-wiki-response-cache' },
      { worker: 'daoyuan-wiki-preview', bucket: 'daoyuan-wiki-preview-response-cache' },
      { worker: 'daoyuan-workshop', bucket: 'daoyuan-workshop-response-cache' },
      { worker: 'daoyuan-workshop-preview', bucket: 'daoyuan-workshop-preview-response-cache' },
    ]);
  });

  it('reads deployments and every page of versions', async () => {
    const script = `${base}/workers/scripts/daoyuan-wiki`;
    const source = client({
      [`GET ${script}/deployments`]: {
        success: true,
        result: { deployments: [{ created_on: '2026-10-22T15:03:44Z', versions: [{ version_id: 'v2', percentage: 100 }] }] },
      },
      [`GET ${script}/versions?page=1&per_page=100`]: {
        success: true,
        result: { items: [{ id: 'v2', metadata: { created_on: '2026-10-22T15:00:00Z' } }] },
        result_info: { total_count: 2 },
        errors: null,
      },
      [`GET ${script}/versions?page=2&per_page=100`]: {
        success: true,
        result: { items: [{ id: 'v1', metadata: { created_on: '2026-10-21T15:00:00Z' } }] },
        result_info: { total_count: 2 },
      },
    }).deployments('daoyuan-wiki');

    await expect(source.deployments()).resolves.toEqual([
      { createdOn: '2026-10-22T15:03:44Z', versionIds: ['v2'] },
    ]);
    await expect(source.versions()).resolves.toEqual([
      { id: 'v2', createdOn: '2026-10-22T15:00:00Z' },
      { id: 'v1', createdOn: '2026-10-21T15:00:00Z' },
    ]);
  });

  it('lists delimited prefixes and deletes a JSON batch of exact keys', async () => {
    const objects = `${base}/r2/buckets/cache/objects`;
    const requests: Request[] = [];
    const bucket = client({
      [`GET ${objects}?prefix=runtime-cache%2F&per_page=1000&delimiter=%2F`]: {
        success: true,
        result: [{ key: 'runtime-cache/README', size: 5 }],
        result_info: { delimited: ['runtime-cache/v1/'], is_truncated: true, cursor: 'next' },
      },
      [`DELETE ${objects}`]: { success: true, result: [] },
    }, requests).bucket('cache');

    await expect(bucket.list({ prefix: 'runtime-cache/', delimiter: '/' })).resolves.toEqual({
      objects: [{ key: 'runtime-cache/README', size: 5 }],
      prefixes: ['runtime-cache/v1/'],
      cursor: 'next',
    });
    const keys = ['runtime-cache/v1/r2-v2/a b/active', 'runtime-cache/v1/r2-v2/c?d/active'];
    await bucket.delete(keys);
    expect(requests[1]!.headers.get('Content-Type')).toBe('application/json');
    expect(await requests[1]!.json()).toEqual(keys);
    expect(requests.map((request) => request.headers.get('Authorization'))).toEqual([
      'Bearer test-token', 'Bearer test-token',
    ]);
  });

  it('surfaces Cloudflare API errors without the request query', async () => {
    const bucket = client({}).bucket('cache');

    await expect(bucket.list({ prefix: 'runtime-cache/' })).rejects.toThrow(
      `Cloudflare API GET /r2/buckets/cache/objects failed: HTTP 404: 10007: not found`,
    );
  });

  it.each(['headers', 'body'] as const)(
    'rejects with a TimeoutError 30 s into a request whose %s stall, and aborts it',
    async (stage) => {
      const test = makeTestRunner();
      const sent: AbortSignal[] = [];
      const bucket = createCloudflareClient({
        accountId,
        apiToken: 'test-token',
        runner: test.runner,
        async fetch(_input, init) {
          const signal = init!.signal!;
          sent.push(signal);
          if (stage === 'headers') {
            return new Promise<never>((_resolve, reject) => {
              signal.addEventListener('abort', () => { reject(signal.reason); }, { once: true });
            });
          }
          return new Response(new ReadableStream<Uint8Array>({
            start(controller) {
              signal.addEventListener('abort', () => { controller.error(signal.reason); }, { once: true });
            },
          }));
        },
      }).bucket('cache');
      try {
        let settled = false;
        const failure = bucket.list({ prefix: 'runtime-cache/' })
          .finally(() => { settled = true; })
          .catch((error: unknown) => error);

        const deadline = await test.nextWakeUp();
        expect(deadline).toBe(30_000);
        await test.advance(deadline - 1);
        expect(settled).toBe(false);
        await test.advance(1);

        expect(await failure).toMatchObject({ name: 'TimeoutError', message: 'The operation was aborted due to timeout' });
        expect(sent).toHaveLength(1);
        expect(sent[0]!.aborted).toBe(true);
        expect(test.pendingSleeps()).toBe(0);
      } finally {
        await test.dispose();
      }
    },
  );

  it('names a non-JSON body as unexpected and keeps the cause of a body that breaks off', async () => {
    const html = createCloudflareClient({
      accountId,
      apiToken: 'test-token',
      fetch: async () => new Response('<html>', { status: 502 }),
    }).bucket('cache');
    await expect(html.list({ prefix: 'runtime-cache/' })).rejects.toThrow(
      'Cloudflare API GET /r2/buckets/cache/objects failed: HTTP 502, unexpected response body',
    );

    const broken = new TypeError('terminated');
    const cut = createCloudflareClient({
      accountId,
      apiToken: 'test-token',
      fetch: async () => new Response(new ReadableStream({
        start(controller) {
          controller.error(broken);
        },
      })),
    }).bucket('cache');
    await expect(cut.list({ prefix: 'runtime-cache/' })).rejects.toMatchObject({
      message: 'Cloudflare API GET /r2/buckets/cache/objects failed: HTTP 200, the response could not be read',
      cause: broken,
    });
  });
});
