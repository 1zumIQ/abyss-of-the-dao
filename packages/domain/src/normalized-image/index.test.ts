import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_DYMOD_LIMITS,
  workshopDymodManifestPayloadSchemaV1,
} from '@daoyuan/domain/dymod/contracts';
import { workshopModalImageSchemaV4 } from '@daoyuan/domain/modal-asset';
import { historicalManifestShapeSchemaV1 } from '@daoyuan/domain/mod-content/manifest';
import { validationAssetSourceSchemaV1 } from '@daoyuan/domain/submission/validation-snapshot';

import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
  isNormalizedImageBlobId,
  workshopNormalizedImageByteLengthSchema,
  workshopNormalizedImageEdgeSchema,
  workshopNormalizedImageMediaTypeSchema,
} from './index';
import { IMAGE_BLUR_DATA_URL_MAX_LENGTH } from '@daoyuan/content/images/limits';
import { imageBlurDataUrlSchema } from '@daoyuan/content/images';

const sha256 = 'a'.repeat(64);

describe('normalized Workshop image', () => {
  it('keeps the shipped media type, caps and placeholder bound', () => {
    expect(WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE).toBe('image/webp');
    expect(WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE).toBe(4_096);
    expect(WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES).toBe(8 * 1024 * 1024);
    expect(IMAGE_BLUR_DATA_URL_MAX_LENGTH).toBe(2_048);
    // The archive limits keep only release-level image bounds.
    expect(Object.keys(WORKSHOP_DYMOD_LIMITS).filter((key) => key.startsWith('image')))
      .toEqual(['imageCount']);
  });

  it('admits each field up to its cap and nothing beyond', () => {
    expect(workshopNormalizedImageMediaTypeSchema.safeParse('image/webp').success).toBe(true);
    expect(workshopNormalizedImageMediaTypeSchema.safeParse('image/png').success).toBe(false);
    for (const [schema, cap] of [
      [workshopNormalizedImageEdgeSchema, WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE],
      [workshopNormalizedImageByteLengthSchema, WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES],
    ] as const) {
      expect(schema.safeParse(1).success).toBe(true);
      expect(schema.safeParse(cap).success).toBe(true);
      expect(schema.safeParse(cap + 1).success).toBe(false);
      expect(schema.safeParse(0).success).toBe(false);
      expect(schema.safeParse(1.5).success).toBe(false);
    }
  });

  it('admits only bounded Base64 WebP placeholders', () => {
    expect(imageBlurDataUrlSchema.safeParse('data:image/webp;base64,AAAA').success).toBe(true);
    expect(imageBlurDataUrlSchema.safeParse('data:image/png;base64,AAAA').success).toBe(false);
    expect(imageBlurDataUrlSchema.safeParse('data:image/webp;base64,AAA').success).toBe(false);
    const prefix = 'data:image/webp;base64,';
    const longest = `${prefix}${'A'.repeat(Math.floor((IMAGE_BLUR_DATA_URL_MAX_LENGTH - prefix.length) / 4) * 4)}`;
    expect(imageBlurDataUrlSchema.safeParse(longest).success).toBe(true);
    expect(imageBlurDataUrlSchema.safeParse(`${longest}AAAA`).success).toBe(false);
  });

  it('addresses a Blob by the image SHA-256', () => {
    expect(isNormalizedImageBlobId({ blobId: `sha256:${sha256}`, sha256 })).toBe(true);
    expect(isNormalizedImageBlobId({ blobId: `sha256:${'b'.repeat(64)}`, sha256 })).toBe(false);
  });

  it('applies the owner to frozen snapshot, Manifest and modal image fields', () => {
    const source = {
      kind: 'draft_private',
      environment: 'preview',
      privateObjectId: '019b1022-8a8e-7a86-96e8-3d458ac37f03',
      normalizerVersion: 'static-lossless-webp-v3',
      blobId: `sha256:${sha256}`,
      sha256,
      mimeType: 'image/webp',
      width: 1,
      height: 1,
      byteLength: 1,
      blurDataURL: 'data:image/webp;base64,AAAA',
    };
    expect(validationAssetSourceSchemaV1.safeParse(source).success).toBe(true);
    expect(validationAssetSourceSchemaV1.safeParse({
      ...source,
      blobId: `sha256:${'b'.repeat(64)}`,
    }).error?.issues).toEqual([expect.objectContaining({ path: ['blobId'] })]);

    const blob = workshopDymodManifestPayloadSchemaV1.shape.blobs.element;
    const manifestBlob = {
      blobId: `sha256:${sha256}`,
      url: 'https://images.example/a.webp',
      sha256,
      mimeType: 'image/webp',
      width: WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
      height: 1,
      byteLength: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
    };
    expect(blob.safeParse(manifestBlob).success).toBe(true);
    expect(blob.safeParse({ ...manifestBlob, width: WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE + 1 }).success).toBe(false);
    // Shipped Manifests never refined the Blob ID; Rules judges it.
    expect(blob.safeParse({ ...manifestBlob, blobId: `sha256:${'b'.repeat(64)}` }).success).toBe(true);

    // Mod-content's Manifest v1 blob index shipped without the caps.
    const uncapped = historicalManifestShapeSchemaV1.shape.payload.shape.blobs.element;
    expect(uncapped.safeParse({ ...manifestBlob, width: WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE + 1 }).success).toBe(true);
    expect(uncapped.safeParse({ ...manifestBlob, mimeType: 'image/png' }).success).toBe(false);

    const image = { url: 'https://images.example/a.webp', theme: 'default', tags: [] };
    expect(workshopModalImageSchemaV4.safeParse({ ...image, width: WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE, height: 1 }).success).toBe(true);
    expect(workshopModalImageSchemaV4.safeParse({ ...image, width: WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE + 1, height: 1 }).success).toBe(false);
  });
});
