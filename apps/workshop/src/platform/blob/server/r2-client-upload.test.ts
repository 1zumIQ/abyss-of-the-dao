import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  workshopR2ClientUploadGrantSchemaV1,
} from '@/platform/blob/client';
import type {
  ServerOwnedBlobPathname,
  WorkshopBlobMetadata,
} from '@/platform/blob';

import { createWorkshopR2ClientUploadHandler } from './r2-client-upload';
import type { WorkshopR2RuntimeConfig } from './r2-runtime-config';

const now = Date.parse('2026-07-30T00:00:00.000Z');
const pathname = (
  'images/quarantine/018f0000-0000-7000-8000-000000000001/source.webp'
) as ServerOwnedBlobPathname;
const callbackUrl =
  'https://workshop.daoyuan.example/workshop/api/internal/blob/upload-completed';
const config = Object.freeze({
  environment: 'preview',
  publicOrigin: 'https://workshop-objects.daoyuan.example',
  accountId: 'a'.repeat(32),
  publicBucketName: 'daoyuan-workshop-preview-public',
  privateBucketName: 'daoyuan-workshop-preview-private',
  accessKeyId: 'r2-access-key-id',
  secretAccessKey: 'r2-secret-access-key',
  uploadCallbackHmacKey: 'h'.repeat(32),
} satisfies WorkshopR2RuntimeConfig);

afterEach(() => {
  vi.useRealTimers();
});

describe('Workshop R2 browser upload adapter', () => {
  it('issues one exact immutable PUT and verifies the authenticated completion', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const completed = vi.fn(async () => undefined);
    let metadata: WorkshopBlobMetadata<'private'> | null = null;
    const handler = createWorkshopR2ClientUploadHandler({
      config,
      now: () => now,
      head: async () => metadata,
    });
    const request = new Request(
      'https://workshop.daoyuan.example/workshop/api/assets/uploads',
      { method: 'POST' },
    );
    const authorize = vi.fn(async () => ({
      pathname,
      allowedContentTypes: ['image/webp'],
      maximumSizeInBytes: 1_024,
      validUntil: now + 300_000,
      tokenPayload: 'upload-intent',
      callbackUrl,
    }));

    const generated = await handler({
      request,
      body: {
        type: 'blob.generate-client-token',
        payload: {
          pathname,
          clientPayload: 'upload-intent',
          multipart: false,
          contentType: 'image/webp',
        },
      },
      authorize,
      completed,
    });
    expect(generated.type).toBe('blob.generate-client-token');
    if (generated.type !== 'blob.generate-client-token') throw new Error();
    const grant = workshopR2ClientUploadGrantSchemaV1.parse(
      JSON.parse(generated.clientToken),
    );
    expect(grant).toMatchObject({
      pathname,
      contentType: 'image/webp',
      headers: {
        'Content-Type': 'image/webp',
        'If-None-Match': '*',
      },
      callback: { url: callbackUrl },
      tokenPayload: 'upload-intent',
      validUntil: now + 300_000,
    });
    expect(new URL(grant.uploadUrl)).toMatchObject({
      hostname: `${config.accountId}.r2.cloudflarestorage.com`,
      pathname: `/${config.privateBucketName}/${pathname}`,
    });
    expect(grant.callback.authorization).toMatch(/^Bearer [^.]+\.[^.]+$/u);

    metadata = Object.freeze({
      pathname,
      url: grant.stableObjectUrl,
      contentType: 'image/webp',
      contentDisposition: 'inline',
      cacheControl: 'private, max-age=0',
      etag: 'etag-v1',
      size: 512,
      uploadedAt: new Date(now),
    });
    const completionRequest = new Request(callbackUrl, {
      method: 'POST',
      headers: { Authorization: grant.callback.authorization },
    });
    await expect(handler({
      request: completionRequest,
      body: {
        type: 'blob.upload-completed',
        payload: {
          blob: {
            pathname,
            url: grant.stableObjectUrl,
            downloadUrl: grant.stableDownloadUrl,
            contentType: 'image/webp',
            contentDisposition: 'inline',
            etag: '"etag-v1"',
          },
          tokenPayload: 'upload-intent',
        },
      },
      authorize,
      completed,
    })).resolves.toEqual({
      type: 'blob.upload-completed',
      response: 'ok',
    });
    expect(completed).toHaveBeenCalledExactlyOnceWith({
      blob: {
        pathname,
        url: grant.stableObjectUrl,
        contentType: 'image/webp',
        contentDisposition: 'inline',
        etag: 'etag-v1',
      },
      tokenPayload: 'upload-intent',
    }, { signal: completionRequest.signal });
  });
});
