import { createHash } from 'node:crypto';

import { buildPrivateEntryContentBlobPathname } from '@daoyuan/blob/workshop';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { describe, expect, it, vi } from 'vitest';

import { createMemoryBlobPlatform } from '../../testing/memory-blob-platform';
import {
  createEntryContentResolver,
  EntryContentIntegrityError,
  EntryContentUnavailableError,
} from './entry-content-read-operations';

const packageRecordId = '0190f0b2-6a5e-7c1d-8e2f-3a4b5c6d7e01';
const privateObjectId = '0190f0b2-6a5e-7c1d-8e2f-3a4b5c6d7e02';
const resource = {
  contentVersion: 2,
  type: 'script',
  content: {
    name: 'Script', enabled: true, content: 'export {}', info: '', button: { enabled: false, buttons: [] }, data: {},
    export_with: { data: true, button: true },
  },
};

async function stored(text: string, contentType = 'application/json') {
  const { platform } = createMemoryBlobPlatform();
  const sha256 = createHash('sha256').update(text).digest('hex');
  await platform.privateStore.put({
    pathname: buildPrivateEntryContentBlobPathname({ packageRecordId, sha256 }),
    body: Buffer.from(text),
    contentType,
  } as never);
  return { store: platform.privateStore as never, blobId: `sha256:${sha256}` };
}

describe('entry content reads', () => {
  it('returns the verified canonical resource and reuses it within one operation', async () => {
    const { store, blobId } = await stored(canonicalizeJson(resource));
    const get = vi.spyOn(store as { get: () => unknown }, 'get');
    const resolver = createEntryContentResolver({ privateStore: store, packageRecordId });

    await expect(resolver.read({ privateObjectId, blobId })).resolves.toEqual(resource);
    await resolver.read({ privateObjectId, blobId });
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('distinguishes a missing object from bytes that fail their identity', async () => {
    const { store } = await stored(canonicalizeJson(resource));
    const resolver = createEntryContentResolver({ privateStore: store, packageRecordId });
    await expect(resolver.read({ privateObjectId, blobId: `sha256:${'0'.repeat(64)}` }))
      .rejects.toBeInstanceOf(EntryContentUnavailableError);

    const nonCanonical = await stored(JSON.stringify(resource, null, 2));
    await expect(createEntryContentResolver({ privateStore: nonCanonical.store, packageRecordId })
      .read({ privateObjectId, blobId: nonCanonical.blobId })).rejects.toBeInstanceOf(EntryContentIntegrityError);

    const wrongType = await stored(canonicalizeJson(resource), 'text/plain');
    await expect(createEntryContentResolver({ privateStore: wrongType.store, packageRecordId })
      .read({ privateObjectId, blobId: wrongType.blobId })).rejects.toBeInstanceOf(EntryContentIntegrityError);
  });
});
