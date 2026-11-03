import { createHash } from 'node:crypto';

import type { ServerOwnedBlobPathname } from '@daoyuan/blob/workshop';
import { describe, expect, it, vi } from 'vitest';

import { createCloudflarePrivateEntryContentStore } from './entry-content-backfill-provision';

const credentials = { accountId: 'a'.repeat(32), apiToken: 'token-value-for-tests' };
const pathname = `packages/019b1022-8a8e-7a86-96e8-3d458ac38002/entry-content/${'b'.repeat(64)}.json` as ServerOwnedBlobPathname;
const body = '{"contentVersion":2,"type":"regex"}';
const sha256 = createHash('sha256').update(body).digest('hex');

function store(readBack: string) {
  const fetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => (
    init?.method === 'PUT'
      ? new Response('{}', { status: 200 })
      : new Response(readBack, { status: 200, headers: { etag: '"stored"' } })
  ));
  return { fetch, store: createCloudflarePrivateEntryContentStore(credentials, 'private-bucket', fetch as typeof globalThis.fetch) };
}

const input = {
  pathname,
  body,
  contentType: 'application/json',
  cacheControlMaxAge: 0,
  maximumSizeInBytes: 3 * 1024 * 1024,
  expectedSha256: sha256,
};

describe('Cloudflare private entry-content store', () => {
  it('writes the object and verifies the bytes it reads back', async () => {
    const { fetch, store: privateStore } = store(body);

    await expect(privateStore.put(input)).resolves.toMatchObject({ pathname, etag: '"stored"', verifiedSha256: sha256 });
    expect(fetch).toHaveBeenNthCalledWith(1, expect.stringContaining('/r2/buckets/private-bucket/objects/packages/'), expect.objectContaining({ method: 'PUT' }));
  });

  it('rejects an object whose stored bytes differ', async () => {
    const { store: privateStore } = store(`${body} `);

    await expect(privateStore.put(input)).rejects.toThrow('SHA-256');
  });
});
