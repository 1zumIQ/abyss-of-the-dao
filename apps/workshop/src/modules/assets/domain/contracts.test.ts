import { describe, expect, it } from 'vitest';

import { WORKSHOP_DISPLAY_LABEL_MAX_LENGTH } from '@/modules/content/domain';

import {
  attachNormalizedImageCommandCodec,
  attachNormalizedImageCommandSchemaV2,
  attachedNormalizedImageSchemaV2,
  beginImageUploadCommandCodec,
  beginImageUploadCommandSchemaV2,
  begunImageUploadSchemaV2,
  cancelImageUploadCommandSchemaV1,
  cancelledImageUploadSchemaV1,
  getDraftAssetPreviewCommandSchemaV1,
  getPrivateImagePreviewCommandSchemaV1,
  normalizeImageUploadCommandCodec,
  normalizeImageUploadCommandSchemaV2,
  normalizedImageUploadSchemaV2,
  normalizedPrivateImageMetadataSchemaV1,
  normalizedPrivateImageMetadataSchemaV2,
  privateImagePreviewMetadataSchemaV1,
  WORKSHOP_IMAGE_BLUR_DATA_URL_MAX_LENGTH,
  WORKSHOP_ASSET_IMAGE_NORMALIZER_VERSION,
  WORKSHOP_IMAGE_NORMALIZER_VERSIONS,
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  WORKSHOP_SOURCE_IMAGE_MAX_EDGE,
  WORKSHOP_SOURCE_IMAGE_MAX_PIXELS,
  workshopImageErrorSchemaV1,
  workshopSourceImageMetadataSchema,
} from './contracts';

const draftId = '019b1022-8a8e-7a86-96e8-3d458ac37f01';
const uploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac37f02';
const privateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac37f03';
const assetId = 'asset_019b1022-8a8e-7a86-96e8-3d458ac37f04';
const clientRequestId = '019b1022-8a8e-7a86-96e8-3d458ac37f05';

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

  it('accepts only current upload commands and rejects old or future versions', () => {
    const legacy = {
      schemaVersion: 1 as const,
      data: {
        draftId,
        clientRequestId,
        declaredByteLength: 42,
      },
    };

    expect(beginImageUploadCommandCodec.safeDecode(legacy).success).toBe(false);
    expect(normalizeImageUploadCommandCodec.safeDecode({
      schemaVersion: 1,
      data: { uploadIntentId },
    }).success).toBe(false);
    expect(attachNormalizedImageCommandCodec.safeDecode({
      schemaVersion: 1,
      data: {
        draftId,
        uploadIntentId,
        expectedRevision: 2,
        operation: { kind: 'replace', assetId },
      },
    }).success).toBe(false);
    expect(beginImageUploadCommandCodec.encode({
      ...legacy.data,
      purpose: 'cover',
    })).toEqual({
      schemaVersion: 2,
      data: { ...legacy.data, purpose: 'cover' },
    });
    expect(beginImageUploadCommandSchemaV2.safeParse({
      schemaVersion: 2,
      data: { ...legacy.data, purpose: 'cover' },
    }).success).toBe(true);
    expect(() => beginImageUploadCommandCodec.decode({
      schemaVersion: 3,
      data: { ...legacy.data, purpose: 'asset' },
    })).toThrow();
  });

  it('carries current source media type and opaque upload grants', () => {
    const current = {
      schemaVersion: 2 as const,
      data: {
        draftId,
        clientRequestId,
        declaredByteLength: 42,
        declaredMediaType: 'image/webp' as const,
        purpose: 'cover' as const,
      },
    };

    expect(beginImageUploadCommandCodec.decode(current)).toEqual(current);
    expect(beginImageUploadCommandSchemaV2.parse(current)).toEqual(current);

    const begun = {
      schemaVersion: 2 as const,
      data: {
        uploadIntentId,
        serverChosenUploadPathname: `quarantine/${uploadIntentId}/source`,
        status: 'reserved' as const,
        expiresAt: '2026-07-18T12:00:00+00:00',
        maximumSizeInBytes: 512_000,
        allowedMediaTypes: ['image/jpeg', 'image/png', 'image/webp'] as const,
        uploadGrant: 'opaque-provider-grant',
      },
    };
    expect(begunImageUploadSchemaV2.parse(begun)).toEqual(begun);
    expect(begunImageUploadSchemaV2.safeParse({
      ...begun,
      schemaVersion: 1,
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
        status: 'cancellation_requested',
        reservationReleaseAfter: '2026-08-13T12:13:00.000Z',
      },
    }).success).toBe(true);
  });

  it('normalizes begin and normalize commands to their minimal projections', () => {
    expect(beginImageUploadCommandSchemaV2.parse({
      schemaVersion: 2,
      data: {
        draftId,
        clientRequestId,
        declaredByteLength: WORKSHOP_RAW_IMAGE_MAX_BYTES,
        purpose: 'asset',
      },
    })).toEqual({
      schemaVersion: 2,
      data: {
        draftId,
        clientRequestId,
        declaredByteLength: WORKSHOP_RAW_IMAGE_MAX_BYTES,
        purpose: 'asset',
      },
    });
    expect(normalizeImageUploadCommandSchemaV2.safeParse({
      schemaVersion: 2,
      data: { uploadIntentId },
    }).success).toBe(true);

    expect(beginImageUploadCommandSchemaV2.safeParse({
      schemaVersion: 2,
      data: {
        draftId,
        clientRequestId,
        declaredByteLength: WORKSHOP_RAW_IMAGE_MAX_BYTES + 1,
        purpose: 'asset',
      },
    }).success).toBe(false);
    expect(beginImageUploadCommandSchemaV2.parse({
      schemaVersion: 2,
      envelopeExtension: true,
      data: {
        draftId,
        clientRequestId,
        declaredByteLength: 42,
        purpose: 'asset',
        pathname: 'caller/chosen',
      },
    })).toEqual({
      schemaVersion: 2,
      data: {
        draftId,
        clientRequestId,
        declaredByteLength: 42,
        purpose: 'asset',
      },
    });
    expect(normalizeImageUploadCommandSchemaV2.parse({
      schemaVersion: 2,
      data: {
        uploadIntentId,
        store: 'caller-selected',
        blobId: `sha256:${'a'.repeat(64)}`,
      },
    })).toEqual({ schemaVersion: 2, data: { uploadIntentId } });
    expect(normalizeImageUploadCommandSchemaV2.safeParse({
      schemaVersion: 1,
      data: { uploadIntentId },
    }).success).toBe(false);
  });

  it('models create and replace attachment operations without storage identity input', () => {
    expect(attachNormalizedImageCommandSchemaV2.safeParse({
      schemaVersion: 2,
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
    expect(attachNormalizedImageCommandSchemaV2.safeParse({
      schemaVersion: 2,
      data: {
        draftId,
        uploadIntentId,
        expectedRevision: 2,
        operation: { kind: 'replace', assetId },
      },
    }).success).toBe(true);

    expect(attachNormalizedImageCommandSchemaV2.parse({
      schemaVersion: 2,
      data: {
        draftId,
        uploadIntentId,
        expectedRevision: 2,
        privateObjectId,
        operation: { kind: 'replace', assetId },
      },
    })).toEqual({
      schemaVersion: 2,
      data: {
        draftId,
        uploadIntentId,
        expectedRevision: 2,
        operation: { kind: 'replace', assetId },
      },
    });
    expect(attachNormalizedImageCommandSchemaV2.safeParse({
      schemaVersion: 2,
      data: {
        draftId,
        uploadIntentId,
        expectedRevision: 2,
        operation: { kind: 'create', label: 'Portrait', path: '../escape.webp' },
      },
    }).success).toBe(false);
    expect(attachNormalizedImageCommandSchemaV2.safeParse({
      schemaVersion: 2,
      data: {
        draftId,
        uploadIntentId,
        expectedRevision: 2,
        operation: {
          kind: 'create',
          label: 'x'.repeat(WORKSHOP_DISPLAY_LABEL_MAX_LENGTH + 1),
          path: 'assets/portrait.webp',
        },
      },
    }).success).toBe(false);
  });

  it('returns only current server-selected upload and normalized author metadata', () => {
    expect(begunImageUploadSchemaV2.safeParse({
      schemaVersion: 2,
      data: {
        uploadIntentId,
        serverChosenUploadPathname: `quarantine/${uploadIntentId}/source`,
        status: 'reserved',
        expiresAt: '2026-07-18T12:00:00+00:00',
        maximumSizeInBytes: 512_000,
        allowedMediaTypes: ['image/jpeg', 'image/png', 'image/webp'],
      },
    }).success).toBe(true);
    expect(begunImageUploadSchemaV2.safeParse({
      schemaVersion: 2,
      data: {
        uploadIntentId,
        serverChosenUploadPathname: 'quarantine/a-different-intent/source',
        status: 'reserved',
        expiresAt: '2026-07-18T12:00:00+00:00',
        maximumSizeInBytes: 512_000,
        allowedMediaTypes: ['image/jpeg', 'image/png', 'image/webp'],
      },
    }).success).toBe(false);
    expect(begunImageUploadSchemaV2.parse({
      schemaVersion: 2,
      data: {
        uploadIntentId,
        serverChosenUploadPathname: `quarantine/${uploadIntentId}/source`,
        status: 'reserved',
        expiresAt: '2026-07-18T12:00:00+00:00',
        maximumSizeInBytes: 512_000,
        allowedMediaTypes: ['image/jpeg', 'image/png', 'image/webp'],
        clientToken: 'must-not-cross-the-domain-result',
      },
    })).toEqual({
      schemaVersion: 2,
      data: {
        uploadIntentId,
        serverChosenUploadPathname: `quarantine/${uploadIntentId}/source`,
        status: 'reserved',
        expiresAt: '2026-07-18T12:00:00+00:00',
        maximumSizeInBytes: 512_000,
        allowedMediaTypes: ['image/jpeg', 'image/png', 'image/webp'],
      },
    });

    expect(normalizedImageUploadSchemaV2.safeParse({
      schemaVersion: 2,
      data: {
        uploadIntentId,
        status: 'ready',
        normalizerVersion: WORKSHOP_ASSET_IMAGE_NORMALIZER_VERSION,
        mimeType: 'image/webp',
        width: 1024,
        height: 1536,
        byteLength: 284_193,
        blurDataURL: 'data:image/webp;base64,AAAA',
      },
    }).success).toBe(true);
    expect(normalizedImageUploadSchemaV2.parse({
      schemaVersion: 2,
      data: {
        uploadIntentId,
        status: 'ready',
        normalizerVersion: WORKSHOP_ASSET_IMAGE_NORMALIZER_VERSION,
        mimeType: 'image/webp',
        width: 1024,
        height: 1536,
        byteLength: 284_193,
        blurDataURL: 'data:image/webp;base64,AAAA',
        privateUrl: 'https://private.example/image.webp',
      },
    })).toEqual({
      schemaVersion: 2,
      data: {
        uploadIntentId,
        status: 'ready',
        normalizerVersion: WORKSHOP_ASSET_IMAGE_NORMALIZER_VERSION,
        mimeType: 'image/webp',
        width: 1024,
        height: 1536,
        byteLength: 284_193,
        blurDataURL: 'data:image/webp;base64,AAAA',
      },
    });
    expect(begunImageUploadSchemaV2.safeParse({
      schemaVersion: 1,
      data: {
        uploadIntentId,
        serverChosenUploadPathname: `quarantine/${uploadIntentId}/source`,
        status: 'reserved',
        expiresAt: '2026-07-18T12:00:00+00:00',
        maximumSizeInBytes: 512_000,
        allowedMediaTypes: ['image/jpeg', 'image/png', 'image/webp'],
      },
    }).success).toBe(false);
    expect(normalizedImageUploadSchemaV2.safeParse({
      schemaVersion: 1,
      data: {
        uploadIntentId,
        status: 'ready',
        normalizerVersion: WORKSHOP_ASSET_IMAGE_NORMALIZER_VERSION,
        mimeType: 'image/webp',
        width: 1024,
        height: 1536,
        byteLength: 284_193,
      },
    }).success).toBe(false);
  });

  it('strictly validates attach and preview response metadata', () => {
    expect(attachedNormalizedImageSchemaV2.safeParse({
      schemaVersion: 2,
      data: { draftId, assetId, revision: 3, status: 'attached' },
    }).success).toBe(true);
    expect(attachedNormalizedImageSchemaV2.safeParse({
      schemaVersion: 1,
      data: { draftId, assetId, revision: 3, status: 'attached' },
    }).success).toBe(false);
    expect(getPrivateImagePreviewCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: { privateObjectId },
    }).success).toBe(true);
    expect(getDraftAssetPreviewCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: { draftId, assetId },
    }).success).toBe(true);
    expect(getDraftAssetPreviewCommandSchemaV1.safeParse({
      schemaVersion: 2,
      data: { draftId, assetId },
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
      }).success).toBe(true);
    }
    expect(normalizedPrivateImageMetadataSchemaV1.safeParse({
      normalizerVersion: 'sharp-static-future-webp-v3',
      blobId: `sha256:${sha256}`,
      sha256,
      mimeType: 'image/webp',
      width: 1,
      height: 1,
      byteLength: 1,
    }).success).toBe(false);
    expect(normalizedPrivateImageMetadataSchemaV1.safeParse({
      normalizerVersion: WORKSHOP_ASSET_IMAGE_NORMALIZER_VERSION,
      blobId: `sha256:${'b'.repeat(64)}`,
      sha256,
      mimeType: 'image/webp',
      width: 1,
      height: 1,
      byteLength: 1,
    }).success).toBe(false);
  });

  it('requires bounded WebP blur metadata on every current normalized image', () => {
    const sha256 = 'a'.repeat(64);
    const metadata = {
      normalizerVersion: WORKSHOP_ASSET_IMAGE_NORMALIZER_VERSION,
      blobId: `sha256:${sha256}`,
      sha256,
      mimeType: 'image/webp' as const,
      width: 16,
      height: 9,
      byteLength: 512,
      blurDataURL: 'data:image/webp;base64,AAAA',
    };

    expect(normalizedPrivateImageMetadataSchemaV2.parse(metadata)).toEqual(metadata);
    expect(normalizedImageUploadSchemaV2.safeParse({
      schemaVersion: 2,
      data: {
        uploadIntentId,
        status: 'ready',
        ...metadata,
      },
    }).success).toBe(true);
    const { blurDataURL, ...withoutBlur } = metadata;
    void blurDataURL;
    expect(normalizedPrivateImageMetadataSchemaV2.safeParse(withoutBlur).success)
      .toBe(false);
    expect(normalizedImageUploadSchemaV2.safeParse({
      schemaVersion: 2,
      data: {
        uploadIntentId,
        status: 'ready',
        ...withoutBlur,
      },
    }).success).toBe(false);
    expect(normalizedPrivateImageMetadataSchemaV2.safeParse({
      ...metadata,
      blurDataURL: 'data:image/png;base64,AAAA',
    }).success).toBe(false);
    expect(normalizedPrivateImageMetadataSchemaV2.safeParse({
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
