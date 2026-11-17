import { createHash } from 'node:crypto';

import type { ServerOwnedBlobPathname } from '@daoyuan/blob/workshop';
import { describe, expect, it, vi } from 'vitest';

import { createCloudflarePrivateEntryContentStore } from './entry-content-backfill-provision';

const credentials = { accountId: 'a'.repeat(32), apiToken: 'token-value-for-tests' };
const pathname = `packages/019b1022-8a8e-7a86-96e8-3d458ac38002/entry-content/${'b'.repeat(64)}.json` as ServerOwnedBlobPathname;
const body = '{"contentVersion":2,"type":"regex"}';
const sha256 = createHash('sha256').update(body).digest('hex');

function store(storedBody: string) {
  const fetch = vi.fn(async () => Response.json({
    success: true,
    result: { etag: createHash('md5').update(storedBody).digest('hex') },
  }));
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
  it('verifies the upload response without downloading the object', async () => {
    const { fetch, store: privateStore } = store(body);

    await expect(privateStore.put(input)).resolves.toMatchObject({ pathname, etag: createHash('md5').update(body).digest('hex') });
    expect(fetch).toHaveBeenCalledExactlyOnceWith( expect.stringContaining('/r2/buckets/private-bucket/objects/packages/'), expect.objectContaining({ method: 'PUT' }));
  });

  it('rejects an object whose stored bytes differ', async () => {
    const { store: privateStore } = store(`${body} `);

    // Operator-facing error with no code; it is the only refusal that names the ETag check.
    await expect(privateStore.put(input)).rejects.toThrow('ETag does not match');
  });
});
