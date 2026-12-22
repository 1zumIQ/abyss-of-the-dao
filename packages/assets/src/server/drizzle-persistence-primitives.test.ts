import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
} from '@daoyuan/domain/normalized-image';
import { WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION } from '@daoyuan/domain/dymod/contracts';
import { WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE } from '@daoyuan/domain/entry-content/resource';

import { projectAssetPreview } from './drizzle-persistence-primitives';

const sha256 = 'a'.repeat(64);
const row = {
  pathname: `packages/019b1022-8a8e-7a86-96e8-3d458ac37701/drafts/019b1022-8a8e-7a86-96e8-3d458ac37702/assets/019b1022-8a8e-7a86-96e8-3d458ac37703/${sha256}.webp`,
  blobId: `sha256:${sha256}`,
  sha256,
  mimeType: 'image/webp',
  normalizerVersion: WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION,
  width: 4,
  height: 3,
  byteLength: 12,
  blurDataUrl: 'data:image/webp;base64,AAAA',
  etag: 'private-etag',
};

describe('private asset preview projection', () => {
  it('decodes a stored image once with the Domain image schema', () => {
    expect(projectAssetPreview('private', row)).toEqual({
      store: 'private',
      pathname: row.pathname,
      blobId: row.blobId,
      sha256,
      mimeType: 'image/webp',
      width: 4,
      height: 3,
      byteLength: 12,
      etag: 'private-etag',
    });
  });

  it.each([
    ['an entry-content object', {
      mimeType: WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
      width: null,
      height: null,
      blurDataUrl: null,
    }],
    ['a Blob ID of other bytes', { blobId: `sha256:${'b'.repeat(64)}` }],
    ['an image above the normalized byte limit', { byteLength: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES + 1 }],
    ['an image above the normalized edge limit', { width: WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE + 1 }],
    ['an object without an ETag', { etag: null }],
  ])('rejects %s', (_label, overrides) => {
    expect(projectAssetPreview('private', { ...row, ...overrides })).toBeNull();
  });
});
