import { describe, expect, it } from 'vitest';

import { WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES } from '@daoyuan/domain/normalized-image';
import { IMAGE_BLUR_DATA_URL_MAX_LENGTH } from '@daoyuan/content/images/limits';
import { WORKSHOP_ASSET_LABEL_MAX_LENGTH } from '@daoyuan/domain/mod-content/primitives';

import {
  attachNormalizedImageBodySchemaV1,
  attachedNormalizedImageSchemaV1,
  beginImageUploadCommandCodec,
  begunImageUploadSchemaV1,
  cancelledImageUploadSchemaV1,
  draftAssetPreviewParametersSchema,
  normalizedImageUploadSchemaV1,
  normalizedPrivateImageMetadataSchemaV1,
  readNormalizedImageRow,
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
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
    expect(beginImageUploadCommandCodec.currentSchema.safeParse({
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
    expect(beginImageUploadCommandCodec.currentSchema.parse(current)).toEqual(current);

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

  it('validates the release horizon response of a cancellation', () => {
    expect(cancelledImageUploadSchemaV1.safeParse({
      schemaVersion: 1,
      data: {
        uploadIntentId,
        status: 'expired',
      },
    }).success).toBe(true);
  });

  const upload = (declaredByteLength: number) => ({
    schemaVersion: 1,
    data: { draftId, clientRequestId, declaredByteLength, declaredMediaType: 'image/png' },
  });

  it('bounds the declared upload size', () => {
    const largest = upload(WORKSHOP_RAW_IMAGE_MAX_BYTES);
    expect(beginImageUploadCommandCodec.currentSchema.parse(largest)).toEqual(largest);
    expect(beginImageUploadCommandCodec.currentSchema.safeParse(upload(WORKSHOP_RAW_IMAGE_MAX_BYTES + 1)).success).toBe(false);
  });

  it('strips caller-supplied storage details from upload commands', () => {
    const begin = upload(42);
    expect(beginImageUploadCommandCodec.currentSchema.parse({
      ...begin, envelopeExtension: true, data: { ...begin.data, pathname: 'caller/chosen' },
    })).toEqual(begin);
  });

  const attachment = { draftId, expectedRevision: 2 };
  const create = { kind: 'create', label: 'Portrait', path: 'assets/portrait.webp' };
  const replace = { kind: 'replace', assetId };

  it.each([
    ['create', create, true],
    ['replace', replace, true],
    ['path traversal', { ...create, path: '../escape.webp' }, false],
    ['label at the storage limit', { ...create, label: '图'.repeat(WORKSHOP_ASSET_LABEL_MAX_LENGTH) }, true],
    ['overlong label', { ...create, label: '图'.repeat(WORKSHOP_ASSET_LABEL_MAX_LENGTH + 1) }, false],
  ] as const)('validates the attachment operation (%s)', (_name, operation, accepted) => {
    expect(attachNormalizedImageBodySchemaV1.safeParse({
      schemaVersion: 1, data: { ...attachment, operation },
    }).success).toBe(accepted);
  });

  it('strips caller-supplied private object IDs from attachment commands', () => {
    const command = { schemaVersion: 1, data: { ...attachment, operation: replace } };
    expect(attachNormalizedImageBodySchemaV1.parse({
      ...command, data: { ...command.data, privateObjectId },
    })).toEqual(command);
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
    const parameters = { draftId, assetId, contentVersion: 'a'.repeat(64) };
    expect(draftAssetPreviewParametersSchema.safeParse(parameters).success).toBe(true);
    expect(draftAssetPreviewParametersSchema.safeParse({ draftId, assetId }).success).toBe(false);
    expect(draftAssetPreviewParametersSchema.safeParse({ ...parameters, contentVersion: 'A'.repeat(64) }).success).toBe(false);
  });

  const sha256 = 'a'.repeat(64);
  const privateImage = {
    normalizerVersion: WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION,
    blobId: `sha256:${sha256}`,
    sha256,
    mimeType: 'image/webp',
    width: 1,
    height: 1,
    byteLength: 1,
    blurDataURL: 'data:image/webp;base64,AAAA',
  };

  it('accepts maximal normalized bytes of the current normalizer', () => {
    expect(normalizedPrivateImageMetadataSchemaV1.safeParse({
      ...privateImage, byteLength: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
    }).success).toBe(true);
  });

  it.each([
    'sharp-static-webp-v1',
    'sharp-static-cover-webp-v1',
    'sharp-static-future-webp-v3',
  ])('rejects unsupported image normalizer %s', (normalizerVersion) => {
    expect(normalizedPrivateImageMetadataSchemaV1.safeParse({ ...privateImage, normalizerVersion }).success).toBe(false);
  });

  it('requires the private blob ID to match the normalized bytes hash', () => {
    expect(normalizedPrivateImageMetadataSchemaV1.safeParse({
      ...privateImage, blobId: `sha256:${'b'.repeat(64)}`,
    }).success).toBe(false);
  });

  it('reads the image columns of a stored row and refuses one that is not an image', () => {
    const row = { ...privateImage, privateObjectId: uploadIntentId, etag: null };

    expect(readNormalizedImageRow(row).data).toEqual(privateImage);
    expect(normalizedPrivateImageMetadataSchemaV1.safeParse(row).success).toBe(false);
    expect(readNormalizedImageRow({ ...row, width: null }).success).toBe(false);
    expect(readNormalizedImageRow({ ...row, blobId: `sha256:${'b'.repeat(64)}` }).success).toBe(false);
  });

  it('requires bounded WebP blur metadata on every current normalized image', () => {
    const metadata = { ...privateImage, width: 16, height: 9, byteLength: 512 };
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
        'A'.repeat(IMAGE_BLUR_DATA_URL_MAX_LENGTH)
      }`,
    }).success).toBe(false);
  });
});
