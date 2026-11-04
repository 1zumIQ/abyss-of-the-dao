import 'server-only';

import { createHash } from 'node:crypto';

import { WorkshopImageError } from '@daoyuan/domain/assets';
import {
  WORKSHOP_ENTRY_CONTENT_MAX_BYTES,
  WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
} from '@daoyuan/domain/entry-content/resource';
import type { ServerOwnedBlobPathname, WorkshopBlobStorePort } from '@daoyuan/blob/workshop';

export type EntryContentObjectIdentity = Readonly<{
  sha256: string;
  blobId: string;
  byteLength: number;
}>;

/** The object identity Assets owns: the SHA-256 of the canonical resource bytes. */
export function identifyEntryContentBytes(canonicalBytes: Uint8Array): EntryContentObjectIdentity {
  const sha256 = createHash('sha256').update(canonicalBytes).digest('hex');
  return Object.freeze({ sha256, blobId: `sha256:${sha256}`, byteLength: canonicalBytes.byteLength });
}

/** Writes canonical resource bytes and accepts only metadata that proves the exact write. */
export async function putEntryContentObject(
  privateStore: Pick<WorkshopBlobStorePort<'private'>, 'put'>,
  record: Readonly<{
    pathname: ServerOwnedBlobPathname;
    canonicalBytes: Uint8Array;
    sha256: string;
    signal?: AbortSignal;
  }>,
): Promise<Readonly<{ blobUrl: string; etag: string }>> {
  const written = await privateStore.put({
    pathname: record.pathname,
    body: Buffer.from(record.canonicalBytes),
    contentType: WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
    cacheControlMaxAge: 0,
    maximumSizeInBytes: WORKSHOP_ENTRY_CONTENT_MAX_BYTES,
    expectedSha256: record.sha256,
    ...(record.signal ? { signal: record.signal } : {}),
  });
  if (
    written.pathname !== record.pathname
    || written.contentType !== WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE
    || written.url.length === 0
    || written.etag.length === 0
    || (written.verifiedSha256 !== undefined && written.verifiedSha256 !== record.sha256)
  ) {
    throw new WorkshopImageError('PRIVATE_IMAGE_NOT_AVAILABLE', 'The entry-content write metadata is invalid');
  }
  return Object.freeze({ blobUrl: written.url, etag: written.etag });
}
