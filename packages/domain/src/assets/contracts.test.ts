import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_IMAGE_BLUR_DATA_URL_MAX_LENGTH,
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
} from '@daoyuan/domain/normalized-image';
import { WORKSHOP_ASSET_LABEL_MAX_LENGTH } from '@daoyuan/domain/mod-content/primitives';

import {
  attachNormalizedImageCommandSchemaV1,
  attachedNormalizedImageSchemaV1,
  beginImageUploadCommandCodec,
  beginImageUploadCommandSchemaV1,
  begunImageUploadSchemaV1,
  cancelImageUploadCommandSchemaV1,
  cancelledImageUploadSchemaV1,
  getDraftAssetPreviewCommandSchemaV1,
  getPrivateImagePreviewCommandSchemaV1,
  normalizeImageUploadCommandSchemaV1,
  normalizedImageUploadSchemaV1,
  normalizedPrivateImageMetadataSchemaV1,
  privateImagePreviewMetadataSchemaV1,
  WORKSHOP_IMAGE_NORMALIZER_VERSIONS,
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  WORKSHOP_SOURCE_IMAGE_MAX_EDGE,
  WORKSHOP_SOURCE_IMAGE_MAX_PIXELS,
  workshopImageErrorSchemaV1,
  workshopSourceImageMetadataSchema,
} from './contracts';
import { WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION } from '@daoyuan/domain/dymod/contracts';

const draftId = '019b1022-8a8e-7a86-96e8-3d458ac37f01';
const uploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac37f02';
const privateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac37f03';
const assetId = 'asset_019b1022-8a8e-7a86-96e8-3d458ac37f04';
const clientRequestId = '019b1022-8a8e-7a86-96e8-3d458ac37f05';

/** A thrown ZodError, identified by one issue's path and code (plus any other issue fields given). */
const zodIssue = (path: readonly PropertyKey[], code: string, fields: Record<string, unknown> = {}) =>
  expect.objectContaining({ issues: expect.arrayContaining([expect.objectContaining({ path, code, ...fields })]) });

describe('Workshop image protocol', () => {
  it('shares the source metadata limits used before upload and during normalization', () => {
    expect(workshopSourceImageMetadataSchema.parse({
      byteLength: WORKSHOP_RAW_IMAGE_MAX_BYTES,
      mimeType: 'image/png',
      width: WORKSHOP_SOURCE_IMAGE_MAX_EDGE,
      height: 1,
    })).toEqual({
      byteLength: WORKSHOP_RAW_IMAGE_MAX_BYTES,
      mimeType: 'image/png',
      width: WORKSHOP_SOURCE_IMAGE_MAX_EDGE,
      height: 1,
    });
    expect(workshopSourceImageMetadataSchema.safeParse({
      byteLength: 1,
      mimeType: 'image/gif',
      width: 1,
      height: 1,
    }).success).toBe(false);
    expect(workshopSourceImageMetadataSchema.safeParse({
      byteLength: 1,
      mimeType: 'image/png',
      width: WORKSHOP_SOURCE_IMAGE_MAX_PIXELS / 5_000 + 1,
      height: 5_000,
    }).success).toBe(false);
  });

  it('accepts only current upload commands and rejects unknown versions', () => {
    const data = {
      draftId,
      clientRequestId,
      declaredByteLength: 42,
      declaredMediaType: 'image/png' as const,
    };

    expect(beginImageUploadCommandCodec.encode(data)).toEqual({
      schemaVersion: 1,
      data,
    });
    expect(beginImageUploadCommandSchemaV1.safeParse({
      schemaVersion: 2,
      data: { ...data, purpose: 'cover' },
    }).success).toBe(false);
    expect(() => beginImageUploadCommandCodec.decode({
      schemaVersion: 4,
      data,
    })).toThrow(zodIssue(['schemaVersion'], 'invalid_value'));
  });

  it('carries the current source declaration and server upload deadline', () => {
    const current = {
      schemaVersion: 1 as const,
      data: {
        draftId,
        clientRequestId,
        declaredByteLength: 42,
        declaredMediaType: 'image/webp' as const,
      },
    };

    expect(beginImageUploadCommandCodec.decode(current)).toEqual(current);
    expect(beginImageUploadCommandSchemaV1.parse(current)).toEqual(current);

    const begun = {
      schemaVersion: 1 as const,
      data: {
        uploadIntentId,
        status: 'reserved' as const,
        uploadDeadlineAt: '2026-07-18T12:03:00+00:00',
        maximumSizeInBytes: 512_000,
        allowedMediaTypes: ['image/jpeg', 'image/png', 'image/webp'] as const,
      },
    };
    expect(begunImageUploadSchemaV1.parse(begun)).toEqual(begun);
    expect(begunImageUploadSchemaV1.safeParse({
      ...begun,
      schemaVersion: 2,
    }).success).toBe(false);
  });

  it('validates the owner cancellation command and release horizon response', () => {
    expect(cancelImageUploadCommandSchemaV1.parse({
      schemaVersion: 1,
      data: { uploadIntentId, ignored: true },
    })).toEqual({
      schemaVersion: 1,
      data: { uploadIntentId },
    });
    expect(cancelledImageUploadSchemaV1.safeParse({
      schemaVersion: 1,
      data: {
        uploadIntentId,
        status: 'expired',
      },
    }).success).toBe(true);
  });

  it('normalizes begin and normalize commands to their minimal projections', () => {
    expect(beginImageUploadCommandSchemaV1.parse({
      schemaVersion: 1,
      data: {
        draftId,
        clientRequestId,
        declaredByteLength: WORKSHOP_RAW_IMAGE_MAX_BYTES,
        declaredMediaType: 'image/png',
      },
    })).toEqual({
      schemaVersion: 1,
      data: {
        draftId,
        clientRequestId,
        declaredByteLength: WORKSHOP_RAW_IMAGE_MAX_BYTES,
        declaredMediaType: 'image/png',
      },
    });
    expect(normalizeImageUploadCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: { uploadIntentId },
    }).success).toBe(true);

    expect(beginImageUploadCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: {
        draftId,
        clientRequestId,
        declaredByteLength: WORKSHOP_RAW_IMAGE_MAX_BYTES + 1,
        declaredMediaType: 'image/png',
      },
    }).success).toBe(false);
    expect(beginImageUploadCommandSchemaV1.parse({
      schemaVersion: 1,
      envelopeExtension: true,
      data: {
        draftId,
        clientRequestId,
        declaredByteLength: 42,
        declaredMediaType: 'image/png',
        pathname: 'caller/chosen',
      },
    })).toEqual({
      schemaVersion: 1,
      data: {
        draftId,
        clientRequestId,
        declaredByteLength: 42,
        declaredMediaType: 'image/png',
      },
    });
    expect(normalizeImageUploadCommandSchemaV1.parse({
      schemaVersion: 1,
      data: {
        uploadIntentId,
        store: 'caller-selected',
        blobId: `sha256:${'a'.repeat(64)}`,
      },
    })).toEqual({ schemaVersion: 1, data: { uploadIntentId } });
    expect(normalizeImageUploadCommandSchemaV1.safeParse({
      schemaVersion: 2,
      data: { uploadIntentId },
    }).success).toBe(false);
  });

  it('models create and replace attachment operations without storage identity input', () => {
    expect(attachNormalizedImageCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: {
        draftId,
        uploadIntentId,
        expectedRevision: 2,
        operation: {
          kind: 'create',
          label: 'Portrait',
          path: 'assets/portrait.webp',
        },
      },
    }).success).toBe(true);
    expect(attachNormalizedImageCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: {
        draftId,
        uploadIntentId,
        expectedRevision: 2,
        operation: { kind: 'replace', assetId },
      },
    }).success).toBe(true);

    expect(attachNormalizedImageCommandSchemaV1.parse({
      schemaVersion: 1,
      data: {
        draftId,
        uploadIntentId,
        expectedRevision: 2,
        privateObjectId,
        operation: { kind: 'replace', assetId },
      },
    })).toEqual({
      schemaVersion: 1,
      data: {
        draftId,
        uploadIntentId,
        expectedRevision: 2,
        operation: { kind: 'replace', assetId },
      },
    });
    expect(attachNormalizedImageCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: {
        draftId,
        uploadIntentId,
        expectedRevision: 2,
        operation: { kind: 'create', label: 'Portrait', path: '../escape.webp' },
      },
    }).success).toBe(false);
    expect(attachNormalizedImageCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: {
        draftId,
        uploadIntentId,
        expectedRevision: 2,
        operation: {
          kind: 'create',
          label: '图'.repeat(WORKSHOP_ASSET_LABEL_MAX_LENGTH),
          path: 'assets/portrait.webp',
        },
      },
    }).success).toBe(true);
    // Release asset labels are stored under a 120-character database check.
    expect(attachNormalizedImageCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: {
        draftId,
        uploadIntentId,
        expectedRevision: 2,
        operation: {
          kind: 'create',
          label: '图'.repeat(WORKSHOP_ASSET_LABEL_MAX_LENGTH + 1),
          path: 'assets/portrait.webp',
        },
      },
    }).success).toBe(false);
  });

  it('returns only the current upload deadline and normalized metadata', () => {
    const begun = begunImageUploadSchemaV1.parse({
      schemaVersion: 1,
      data: {
        uploadIntentId,
        status: 'reserved',
        uploadDeadlineAt: '2026-07-18T12:03:00+00:00',
        maximumSizeInBytes: 512_000,
        allowedMediaTypes: ['image/jpeg', 'image/png', 'image/webp'],
        futureField: 'must-not-cross-the-domain-result',
      },
    });
    expect(begun).toEqual({
      schemaVersion: 1,
      data: {
        uploadIntentId,
        status: 'reserved',
        uploadDeadlineAt: '2026-07-18T12:03:00+00:00',
        maximumSizeInBytes: 512_000,
        allowedMediaTypes: ['image/jpeg', 'image/png', 'image/webp'],
      },
    });
    expect(begunImageUploadSchemaV1.safeParse({
      schemaVersion: 1,
      data: {
        ...begun.data,
        uploadDeadlineAt: 'not-a-deadline',
      },
    }).success).toBe(false);

    const normalized = normalizedImageUploadSchemaV1.parse({
      schemaVersion: 1,
      data: {
        uploadIntentId,
        status: 'ready',
        normalizerVersion: WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION,
        mimeType: 'image/webp',
        width: 1024,
        height: 1536,
        byteLength: 284_193,
        blurDataURL: 'data:image/webp;base64,AAAA',
        readyExpiresAt: '2026-07-18T12:08:00+00:00',
        privateUrl: 'https://private.example/image.webp',
      },
    });
    expect(normalized).toEqual({
      schemaVersion: 1,
      data: {
        uploadIntentId,
        status: 'ready',
        normalizerVersion: WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION,
        mimeType: 'image/webp',
        width: 1024,
        height: 1536,
        byteLength: 284_193,
        blurDataURL: 'data:image/webp;base64,AAAA',
      },
    });
    expect(normalized.data).not.toHaveProperty('readyExpiresAt');
  });

  it('strictly validates attach and preview response metadata', () => {
    expect(attachedNormalizedImageSchemaV1.safeParse({
      schemaVersion: 1,
      data: { draftId, assetId, revision: 3, status: 'attached' },
    }).success).toBe(true);
    expect(attachedNormalizedImageSchemaV1.safeParse({
      schemaVersion: 2,
      data: { draftId, assetId, revision: 3, status: 'attached' },
    }).success).toBe(false);
    expect(getPrivateImagePreviewCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: { privateObjectId },
    }).success).toBe(true);
    expect(getDraftAssetPreviewCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: { draftId, assetId, contentVersion: 'a'.repeat(64) },
    }).success).toBe(true);
    expect(getDraftAssetPreviewCommandSchemaV1.safeParse({
      schemaVersion: 2,
      data: { draftId, assetId, contentVersion: 'a'.repeat(64) },
    }).success).toBe(false);
    expect(getDraftAssetPreviewCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: { draftId, assetId },
    }).success).toBe(false);
    expect(getDraftAssetPreviewCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: { draftId, assetId, contentVersion: 'A'.repeat(64) },
    }).success).toBe(false);
    expect(privateImagePreviewMetadataSchemaV1.safeParse({
      schemaVersion: 1,
      data: {
        status: 'ready',
        mimeType: 'image/webp',
        width: 800,
        height: 600,
        byteLength: 100_000,
      },
    }).success).toBe(true);
  });

  it('binds internal blob identity to normalized bytes metadata', () => {
    const sha256 = 'a'.repeat(64);
    for (const normalizerVersion of WORKSHOP_IMAGE_NORMALIZER_VERSIONS) {
      expect(normalizedPrivateImageMetadataSchemaV1.safeParse({
        normalizerVersion,
        blobId: `sha256:${sha256}`,
        sha256,
        mimeType: 'image/webp',
        width: 1,
        height: 1,
        byteLength: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
        blurDataURL: 'data:image/webp;base64,AAAA',
      }).success).toBe(true);
    }
    for (const removedNormalizerVersion of [
      'sharp-static-webp-v1',
      'sharp-static-cover-webp-v1',
    ]) {
      expect(normalizedPrivateImageMetadataSchemaV1.safeParse({
        normalizerVersion: removedNormalizerVersion,
        blobId: `sha256:${sha256}`,
        sha256,
        mimeType: 'image/webp',
        width: 1,
        height: 1,
        byteLength: 1,
        blurDataURL: 'data:image/webp;base64,AAAA',
      }).success).toBe(false);
    }
    expect(normalizedPrivateImageMetadataSchemaV1.safeParse({
      normalizerVersion: 'sharp-static-future-webp-v3',
      blobId: `sha256:${sha256}`,
      sha256,
      mimeType: 'image/webp',
      width: 1,
      height: 1,
      byteLength: 1,
      blurDataURL: 'data:image/webp;base64,AAAA',
    }).success).toBe(false);
    expect(normalizedPrivateImageMetadataSchemaV1.safeParse({
      normalizerVersion: WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION,
      blobId: `sha256:${'b'.repeat(64)}`,
      sha256,
      mimeType: 'image/webp',
      width: 1,
      height: 1,
      byteLength: 1,
      blurDataURL: 'data:image/webp;base64,AAAA',
    }).success).toBe(false);
  });

  it('requires bounded WebP blur metadata on every current normalized image', () => {
    const sha256 = 'a'.repeat(64);
    const metadata = {
      normalizerVersion: WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION,
      blobId: `sha256:${sha256}`,
      sha256,
      mimeType: 'image/webp' as const,
      width: 16,
      height: 9,
      byteLength: 512,
      blurDataURL: 'data:image/webp;base64,AAAA',
    };

    expect(normalizedPrivateImageMetadataSchemaV1.parse(metadata)).toEqual(metadata);
    expect(normalizedImageUploadSchemaV1.safeParse({
      schemaVersion: 1,
      data: {
        uploadIntentId,
        status: 'ready',
        ...metadata,
      },
    }).success).toBe(true);
    const { blurDataURL, ...withoutBlur } = metadata;
    void blurDataURL;
    expect(normalizedPrivateImageMetadataSchemaV1.safeParse(withoutBlur).success)
      .toBe(false);
    expect(normalizedImageUploadSchemaV1.safeParse({
      schemaVersion: 1,
      data: {
        uploadIntentId,
        status: 'ready',
        ...withoutBlur,
      },
    }).success).toBe(false);
    expect(normalizedPrivateImageMetadataSchemaV1.safeParse({
      ...metadata,
      blurDataURL: 'data:image/png;base64,AAAA',
    }).success).toBe(false);
    expect(normalizedPrivateImageMetadataSchemaV1.safeParse({
      ...metadata,
      blurDataURL: `data:image/webp;base64,${
        'A'.repeat(WORKSHOP_IMAGE_BLUR_DATA_URL_MAX_LENGTH)
      }`,
    }).success).toBe(false);
  });

  it('uses a versioned public error contract with additive stripping', () => {
    expect(workshopImageErrorSchemaV1.safeParse({
      schemaVersion: 1,
      data: {
        code: 'SOURCE_ANIMATION_NOT_ALLOWED',
        message: 'Animated images are not supported',
      },
    }).success).toBe(true);
    expect(workshopImageErrorSchemaV1.parse({
      schemaVersion: 1,
      envelopeExtension: true,
      data: {
        code: 'SOURCE_ANIMATION_NOT_ALLOWED',
        message: 'Animated images are not supported',
        internalPathname: 'private/source',
      },
    })).toEqual({
      schemaVersion: 1,
      data: {
        code: 'SOURCE_ANIMATION_NOT_ALLOWED',
        message: 'Animated images are not supported',
      },
    });
    expect(workshopImageErrorSchemaV1.safeParse({
      schemaVersion: 2,
      data: {
        code: 'SOURCE_ANIMATION_NOT_ALLOWED',
        message: 'Animated images are not supported',
      },
    }).success).toBe(false);
  });
});
