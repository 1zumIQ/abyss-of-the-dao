import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';
import sharp from 'sharp';

import { type NormalizedPrivateImageMetadataV1 } from '@daoyuan/domain/assets';
import { WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION } from '@daoyuan/domain/dymod/contracts';
import { publicationAssetImageMetadata } from '@daoyuan/publication/domain';

import { verifyNormalizedPublicationImage } from './image-verifier';
import { PublicationImageVerificationError } from './image-verifier-error';

async function fixture(): Promise<Readonly<{
  bytes: Buffer;
  metadata: NormalizedPrivateImageMetadataV1;
}>> {
  const bytes = await sharp({
    create: {
      width: 4,
      height: 3,
      channels: 4,
      background: { r: 32, g: 64, b: 96, alpha: 0.5 },
    },
  }).webp({ lossless: true }).toBuffer();
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  return {
    bytes,
    metadata: {
      normalizerVersion: WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION,
      blobId: `sha256:${sha256}`,
      sha256,
      mimeType: 'image/webp',
      width: 4,
      height: 3,
      byteLength: bytes.byteLength,
      blurDataURL: `data:image/webp;base64,${bytes.toString('base64')}`,
    },
  };
}

describe('publication image verifier', () => {
  it('fully decodes an exact static normalized WebP', async () => {
    const image = await fixture();
    await expect(verifyNormalizedPublicationImage(
      image.bytes,
      image.metadata,
    )).resolves.toBeUndefined();
  });

  it('rejects frozen dimension drift', async () => {
    const image = await fixture();
    await expect(verifyNormalizedPublicationImage(image.bytes, {
      ...image.metadata,
      width: 5,
    })).rejects.toBeInstanceOf(PublicationImageVerificationError);
  });

  it('rejects corrupt bytes even when their hash metadata is self-consistent', async () => {
    const image = await fixture();
    const corrupt = Buffer.from('not a webp');
    const sha256 = createHash('sha256').update(corrupt).digest('hex');
    await expect(verifyNormalizedPublicationImage(corrupt, {
      normalizerVersion: WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION,
      blobId: `sha256:${sha256}`,
      sha256,
      mimeType: 'image/webp',
      width: 1,
      height: 1,
      byteLength: corrupt.byteLength,
      blurDataURL: image.metadata.blurDataURL,
    })).rejects.toBeInstanceOf(PublicationImageVerificationError);
  });

  it('rejects a fully decodable lossy WebP under the lossless profile', async () => {
    const image = await fixture();
    const lossy = await sharp(image.bytes).webp({ quality: 90 }).toBuffer();
    const sha256 = createHash('sha256').update(lossy).digest('hex');
    await expect(verifyNormalizedPublicationImage(lossy, {
      ...image.metadata,
      blobId: `sha256:${sha256}`,
      sha256,
      byteLength: lossy.byteLength,
    })).rejects.toBeInstanceOf(PublicationImageVerificationError);
  });

  it('rejects corrupt LQIP bytes in otherwise current metadata', async () => {
    const image = await fixture();
    await expect(verifyNormalizedPublicationImage(image.bytes, {
      ...image.metadata,
      blurDataURL: 'data:image/webp;base64,AAAA',
    })).rejects.toBeInstanceOf(PublicationImageVerificationError);
  });

  it('rejects metadata outside the current normalized image contract', async () => {
    const image = await fixture();
    const historicalMetadata: Record<string, unknown> = { ...image.metadata };
    Reflect.deleteProperty(historicalMetadata, 'blurDataURL');
    await expect(verifyNormalizedPublicationImage(
      image.bytes,
      historicalMetadata as NormalizedPrivateImageMetadataV1,
    )).rejects.toBeInstanceOf(PublicationImageVerificationError);

    await expect(verifyNormalizedPublicationImage(image.bytes, {
      ...image.metadata,
      legacyField: true,
    } as NormalizedPrivateImageMetadataV1)).rejects.toBeInstanceOf(
      PublicationImageVerificationError,
    );
  });

  it('projects a frozen descriptor to the exact current image contract', async () => {
    const image = await fixture();
    const metadata = publicationAssetImageMetadata({
      kind: 'asset',
      assetId: 'asset_01890d57-02d8-7cc1-98a1-123456789a01',
      ...image.metadata,
    });

    expect(metadata).toEqual(image.metadata);
    expect(metadata).not.toHaveProperty('kind');
    expect(metadata).not.toHaveProperty('assetId');
    await expect(verifyNormalizedPublicationImage(image.bytes, metadata))
      .resolves.toBeUndefined();
  });
});
