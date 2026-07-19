import { createHash } from 'node:crypto';

import { describe, expect, it } from '@jest/globals';

import {
  buildReleaseImageBlobPathname,
  type WorkshopBlobPlatformPort,
} from '@/platform/blob';

import { createWorkshopReviewAssetPreviewPort } from './asset-preview';
import type { ReviewAssetStorageSource } from './persistence';

const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac37701';
const releaseId = '019b1022-8a8e-7a86-96e8-3d458ac37702';
const assetId = 'asset_019b1022-8a8e-7a86-96e8-3d458ac37703';
const bytes = new TextEncoder().encode('review release bytes');
const sha256 = createHash('sha256').update(bytes).digest('hex');
const pathname = buildReleaseImageBlobPathname({
  packageRecordId,
  version: '1.0.0',
  sha256,
});
const url = `https://workshop-preview.public.blob.example.test/${pathname}`;
const source: Extract<ReviewAssetStorageSource, { access: 'public' }> = {
  kind: 'inherited_release',
  environment: 'preview',
  releaseId,
  assetId,
  access: 'public',
  storeIdentity: 'workshop-preview-blob-public',
  pathname,
  url,
  downloadUrl: `${url}?download=1`,
  etag: 'review-asset-etag-v1',
  blobId: `sha256:${sha256}`,
  sha256,
  mimeType: 'image/webp',
  byteLength: bytes.byteLength,
  width: 1,
  height: 1,
};

function blobPlatform(metadataOverride: Readonly<Record<string, unknown>> = {}) {
  const unused = async (): Promise<never> => {
    throw new Error('Unexpected Blob operation');
  };
  const get = async () => ({
    stream: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    }),
    metadata: {
      pathname,
      url,
      downloadUrl: `${url}?download=1`,
      contentType: 'image/webp',
      contentDisposition: 'inline',
      cacheControl: 'public, max-age=31536000, immutable',
      etag: source.etag,
      size: bytes.byteLength,
      uploadedAt: new Date('2026-07-19T00:00:00.000Z'),
      ...metadataOverride,
    },
  });
  return {
    environment: 'preview',
    publicStore: {
      access: 'public',
      get,
      head: unused,
      put: unused,
      delete: unused,
    },
    privateStore: {
      access: 'private',
      get: unused,
      head: unused,
      put: unused,
      delete: unused,
      handleUpload: unused,
    },
  } satisfies WorkshopBlobPlatformPort;
}

describe('Workshop review asset preview storage', () => {
  it('returns bytes only after the complete public Blob identity matches', async () => {
    const preview = createWorkshopReviewAssetPreviewPort(blobPlatform());
    await expect(preview.read(source)).resolves.toEqual({
      bytes,
      contentType: 'image/webp',
      etag: source.etag,
    });
  });

  it.each([
    ['provider URL', { url: 'https://other.example.test/asset.webp' }],
    ['provider download URL', {
      downloadUrl: 'https://other.example.test/asset.webp?download=1',
    }],
  ])('fails closed when the persisted %s drifts at read time', async (_label, override) => {
    const preview = createWorkshopReviewAssetPreviewPort(blobPlatform(override));
    await expect(preview.read(source)).rejects.toMatchObject({
      code: 'REVIEW_DATA_INTEGRITY_FAILED',
    });
  });
});
