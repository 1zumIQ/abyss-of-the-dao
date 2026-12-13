import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';
import sharp from 'sharp';

import { type NormalizedPrivateImageMetadataV1 } from '@daoyuan/domain/assets';
import { WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION } from '@daoyuan/domain/dymod/contracts';

import { verifyNormalizedPublicationImage } from './image-verifier';
import { PublicationImageVerificationError } from './image-verifier-error';
import { runPromise } from '@daoyuan/effect-kit/run';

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
    await expect(runPromise(verifyNormalizedPublicationImage(
      image.bytes,
      image.metadata,
    ))).resolves.toBeUndefined();
  });

  type Image = Awaited<ReturnType<typeof fixture>>;

  /** Metadata whose hash identity matches the given bytes. */
  function identityOf(bytes: Buffer, metadata: NormalizedPrivateImageMetadataV1) {
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    return { ...metadata, blobId: `sha256:${sha256}`, sha256, byteLength: bytes.byteLength };
  }

  it.each<[string, (image: Image) => Promise<readonly [Buffer, NormalizedPrivateImageMetadataV1]>]>([
    ['frozen dimension drift', async (image) => [image.bytes, { ...image.metadata, width: 5 }]],
    ['corrupt bytes even when their hash metadata is self-consistent', async (image) => {
      const corrupt = Buffer.from('not a webp');
      return [corrupt, identityOf(corrupt, { ...image.metadata, width: 1, height: 1 })];
    }],
    ['a fully decodable lossy WebP under the lossless profile', async (image) => {
      const lossy = await sharp(image.bytes).webp({ quality: 90 }).toBuffer();
      return [lossy, identityOf(lossy, image.metadata)];
    }],
    ['corrupt LQIP bytes in otherwise current metadata', async (image) => (
      [image.bytes, { ...image.metadata, blurDataURL: 'data:image/webp;base64,AAAA' }]
    )],
    ['historical metadata without an LQIP', async (image) => {
      const historicalMetadata: Record<string, unknown> = { ...image.metadata };
      Reflect.deleteProperty(historicalMetadata, 'blurDataURL');
      return [image.bytes, historicalMetadata as NormalizedPrivateImageMetadataV1];
    }],
    ['metadata with a field outside the current contract', async (image) => (
      [image.bytes, { ...image.metadata, legacyField: true } as NormalizedPrivateImageMetadataV1]
    )],
  ])('rejects %s', async (_name, tamper) => {
    const [bytes, metadata] = await tamper(await fixture());
    await expect(runPromise(verifyNormalizedPublicationImage(bytes, metadata)))
      .rejects.toBeInstanceOf(PublicationImageVerificationError);
  });
});
