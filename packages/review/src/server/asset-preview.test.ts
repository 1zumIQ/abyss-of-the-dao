import {
  buildWorkshopDymodReleaseAssetPathnameV1,
} from '@daoyuan/content/workshop-identity/release-object-pathname';
import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  type WorkshopBlobPlatformPort,
  asServerOwnedPathname,
} from '@daoyuan/blob/workshop';

import { createWorkshopReviewAssetPreviewPort } from './asset-preview';
import type { ReviewAssetStorageSource } from './persistence';

const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac37701';
const releaseId = '019b1022-8a8e-7a86-96e8-3d458ac37702';
const assetId = 'asset_019b1022-8a8e-7a86-96e8-3d458ac37703';
const bytes = new TextEncoder().encode('review release bytes');
const sha256 = createHash('sha256').update(bytes).digest('hex');
const pathname = asServerOwnedPathname(buildWorkshopDymodReleaseAssetPathnameV1({
  packageRecordId,
  version: '1.0.0',
  sha256,
}));
const url = `https://workshop-preview.public.blob.example.test/${pathname}`;
const source: Extract<ReviewAssetStorageSource, { access: 'public' }> = {
  kind: 'release_asset',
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
const privateSource: Extract<ReviewAssetStorageSource, { access: 'private' }> = {
  kind: 'draft_private',
  environment: 'preview',
  privateObjectId: '019b1022-8a8e-7a86-96e8-3d458ac37704',
  access: 'private',
  pathname,
  etag: source.etag,
  blobId: source.blobId,
  sha256,
  mimeType: 'image/webp',
  byteLength: bytes.byteLength,
  width: 1,
  height: 1,
};

function blobPlatform(
  metadataOverride: Readonly<Record<string, unknown>> = {},
  body = bytes,
  access: 'public' | 'private' = 'public',
) {
  const unused = async (): Promise<never> => {
    throw new Error('Unexpected Blob operation');
  };
  const read = () => new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(body);
      controller.close();
    },
  });
  const commonMetadata = {
    pathname,
    url,
    contentType: 'image/webp',
    contentDisposition: 'inline',
    cacheControl: 'public, max-age=31536000, immutable',
    etag: source.etag,
    size: bytes.byteLength,
    uploadedAt: new Date('2026-07-19T00:00:00.000Z'),
  };
  const publicGet = async () => ({
    stream: read(),
    metadata: {
      ...commonMetadata,
      downloadUrl: `${url}?download=1`,
      ...metadataOverride,
    },
  });
  const privateGet = async () => ({
    stream: read(),
    metadata: { ...commonMetadata, ...metadataOverride },
  });
  return {
    environment: 'preview',
    publicStore: {
      access: 'public',
      get: access === 'public' ? publicGet : unused,
      head: unused,
      put: unused,
      delete: unused,
    },
    privateStore: {
      access: 'private',
      get: access === 'private' ? privateGet : unused,
      head: unused,
      put: unused,
      delete: unused,
    },
  } satisfies WorkshopBlobPlatformPort;
}

describe('Workshop review asset preview storage', () => {
  it('returns a stream only after the complete public Blob identity matches', async () => {
    const preview = createWorkshopReviewAssetPreviewPort(blobPlatform());
    const opened = await preview.open(source);
    expect(opened.metadata).toEqual({
      size: bytes.byteLength,
      contentType: 'image/webp',
    });
    await expect(new Response(opened.stream).arrayBuffer())
      .resolves.toEqual(bytes.buffer);
  });

  it('rejects same-length corrupt bytes before exposing a response stream', async () => {
    const corrupt = bytes.slice();
    corrupt[0] = (corrupt[0] ?? 0) ^ 0xff;
    const preview = createWorkshopReviewAssetPreviewPort(blobPlatform({}, corrupt));

    await expect(preview.open(source)).rejects.toMatchObject({
      code: 'REVIEW_DATA_INTEGRITY_FAILED',
    });
  });

  it('returns authenticated private bytes through the verified stream transport', async () => {
    const preview = createWorkshopReviewAssetPreviewPort(blobPlatform({}, bytes, 'private'));
    const opened = await preview.open(privateSource);

    await expect(new Response(opened.stream).arrayBuffer())
      .resolves.toEqual(bytes.buffer);
  });

  it.each([
    ['unquoted provider ETag', 'review-asset-etag-v1', '"review-asset-etag-v1"'],
    ['quoted provider ETag', '"review-asset-etag-v1"', 'review-asset-etag-v1'],
    ['weak quoted provider ETag', 'W/"review-asset-etag-v1"', 'review-asset-etag-v1'],
  ])('accepts %s when equivalent to source ETag', async (_label, providerEtag, sourceEtag) => {
    const preview = createWorkshopReviewAssetPreviewPort(
      blobPlatform({ etag: providerEtag }, bytes, 'private'),
    );
    const opened = await preview.open({ ...privateSource, etag: sourceEtag });
    await expect(new Response(opened.stream).arrayBuffer())
      .resolves.toEqual(bytes.buffer);
  });

  it.each([
    ['provider URL', { url: 'https://other.example.test/asset.webp' }],
    ['provider download URL', {
      downloadUrl: 'https://other.example.test/asset.webp?download=1',
    }],
    ['provider mismatched ETag', { etag: 'completely-different-etag' }],
  ])('fails closed when the persisted %s drifts at read time', async (_label, override) => {
    const preview = createWorkshopReviewAssetPreviewPort(blobPlatform(override));
    await expect(preview.open(source)).rejects.toMatchObject({
      code: 'REVIEW_DATA_INTEGRITY_FAILED',
    });
  });
});
