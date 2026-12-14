import 'server-only';

import { createHash } from 'node:crypto';

import * as Effect from 'effect/Effect';

import { WorkshopImageError } from '@daoyuan/domain/assets';
import {
  WORKSHOP_ENTRY_CONTENT_MAX_BYTES,
  WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
} from '@daoyuan/domain/entry-content/resource';
import type { ServerOwnedBlobPathname, WorkshopBlobStorePort } from '@daoyuan/blob/workshop';
import { portStep } from '@daoyuan/effect-kit/ports';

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

/** Writes canonical resource bytes through an integrity-checked put. */
export const putEntryContentObject = Effect.fn('assets.put-entry-content-object')(function* (
  privateStore: Pick<WorkshopBlobStorePort<'private'>, 'put'>,
  record: Readonly<{
    pathname: ServerOwnedBlobPathname;
    canonicalBytes: Uint8Array;
    sha256: string;
    signal?: AbortSignal;
  }>,
) {
  const written = yield* portStep(() => privateStore.put({
    pathname: record.pathname,
    body: Buffer.from(record.canonicalBytes),
    contentType: WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
    cacheControlMaxAge: 0,
    maximumSizeInBytes: WORKSHOP_ENTRY_CONTENT_MAX_BYTES,
    expectedSha256: record.sha256,
    ...(record.signal ? { signal: record.signal } : {}),
  }));
  // The integrity-checked put already proved the pathname, bytes and ETag.
  if (written.contentType !== WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE) {
    return yield* Effect.fail(
      new WorkshopImageError('PRIVATE_IMAGE_NOT_AVAILABLE', 'The entry-content write metadata is invalid'),
    );
  }
  return Object.freeze({ blobUrl: written.url, etag: written.etag });
});
