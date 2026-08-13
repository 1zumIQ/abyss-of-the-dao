import { describe, expect, it, vi } from 'vitest';

import {
  buildRegistryCurrentBlobPathname,
  type ServerOwnedBlobPathname,
} from '@/platform/blob';
import { workshopR2ClientUploadGrantSchemaV1 } from '@/platform/blob/client';

import {
  createWorkshopR2BlobPlatform,
  createWorkshopR2RegistryCurrentPointerStore,
} from './r2-blob-adapter';
import {
  WorkshopBlobPreconditionFailedError,
  WorkshopBlobProtocolError,
} from './errors';
import type { WorkshopR2RuntimeConfig } from './r2-runtime-config';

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

type TestR2Checksums = Readonly<{
  sha256?: ArrayBuffer;
  toJSON: () => Readonly<{ sha256?: string }>;
}>;

function checksums(sha256?: string): TestR2Checksums {
  return {
    ...(sha256 === undefined
      ? {}
      : { sha256: Uint8Array.from(Buffer.from(sha256, 'hex')).buffer }),
    toJSON: () => (sha256 === undefined ? {} : { sha256 }),
  };
}

function object(
  key: string,
  overrides: Partial<R2Object> = {},
): R2Object {
  return {
    key,
    version: 'version-1',
    size: 4,
    etag: 'etag-v1',
    httpEtag: '"etag-v1"',
    uploaded: new Date('2026-07-30T00:00:00.000Z'),
    checksums: checksums(),
    httpMetadata: {
      contentType: 'application/json',
      contentDisposition: 'inline',
      cacheControl: 'public, max-age=60',
    },
    customMetadata: {},
    storageClass: 'Standard',
    ...overrides,
  } as R2Object;
}

function bucket(
  overrides: Readonly<Record<string, unknown>> = {},
): R2Bucket {
  return {
    head: vi.fn(async () => null),
    get: vi.fn(async () => null),
    put: vi.fn(async (key: string) => object(key)),
    delete: vi.fn(async () => undefined),
    ...overrides,
  } as unknown as R2Bucket;
}

describe('Workshop R2 Blob adapter', () => {
  it('issues a precommit grant from an already-authorized policy', async () => {
    const platform = createWorkshopR2BlobPlatform(config, {
      public: bucket(),
      private: bucket(),
    });
    const uploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac37f04';
    const pathname = `quarantine/${uploadIntentId}/source` as ServerOwnedBlobPathname;
    const validUntil = Date.now() + 5 * 60 * 1_000;

    const issued = await platform.privateStore.issueUploadGrant({
      request: new Request('https://example.test/workshop/api/assets/upload-intents', {
        method: 'POST',
      }),
      uploadPolicy: {
        pathname,
        allowedContentTypes: ['image/jpeg', 'image/png', 'image/webp'],
        maximumSizeInBytes: 1_024,
        validUntil,
        tokenPayload: uploadIntentId,
        callbackUrl: 'https://example.test/workshop/api/internal/blob/upload-completed',
      },
      contentType: 'image/png',
    });

    const grant = workshopR2ClientUploadGrantSchemaV1.parse(JSON.parse(issued.clientToken));
    expect(grant).toMatchObject({
      pathname,
      contentType: 'image/png',
      tokenPayload: uploadIntentId,
      validUntil,
      headers: { 'If-None-Match': '*' },
    });
  });

  it('creates immutable public objects with provider-neutral metadata', async () => {
    const put = vi.fn(async (key: string) => object(key));
    const publicBucket = bucket({ put });
    const platform = createWorkshopR2BlobPlatform(config, {
      public: publicBucket,
      private: bucket(),
    });
    const pathname =
      'workshop-static/registry/v1/indexes/fixture.json' as ServerOwnedBlobPathname;

    await expect(platform.publicStore.put({
      pathname,
      body: Buffer.from('data'),
      contentType: 'application/json',
      cacheControlMaxAge: 60,
      maximumSizeInBytes: 4,
    })).resolves.toEqual({
      pathname,
      url: `https://workshop-objects.daoyuan.example/${pathname}`,
      downloadUrl:
        `https://workshop-objects.daoyuan.example/${pathname}?download=1`,
      contentType: 'application/json',
      contentDisposition: 'inline',
      etag: 'etag-v1',
    });

    expect(put).toHaveBeenCalledWith(pathname, Buffer.from('data'), {
      onlyIf: { etagDoesNotMatch: '*' },
      httpMetadata: {
        contentType: 'application/json',
        contentDisposition: 'inline',
        cacheControl: 'public, max-age=60',
      },
    });
  });

  it('attests an immutable private write only after R2 verifies its SHA-256', async () => {
    const expectedSha256 = 'ab'.repeat(32);
    const put = vi.fn(async (key: string) => object(key, {
      checksums: checksums(expectedSha256),
      httpMetadata: {
        contentType: 'image/webp',
        contentDisposition: 'inline',
        cacheControl: 'private, max-age=0',
      },
    }));
    const platform = createWorkshopR2BlobPlatform(config, {
      public: bucket(),
      private: bucket({ put }),
    });
    const pathname = 'packages/fixture/private/image.webp' as ServerOwnedBlobPathname;

    await expect(platform.privateStore.put({
      pathname,
      body: Buffer.from('data'),
      contentType: 'image/webp',
      cacheControlMaxAge: 0,
      maximumSizeInBytes: 4,
      expectedSha256,
    })).resolves.toMatchObject({ verifiedSha256: expectedSha256 });
    expect(put).toHaveBeenCalledWith(pathname, Buffer.from('data'), {
      onlyIf: { etagDoesNotMatch: '*' },
      sha256: expectedSha256,
      httpMetadata: {
        contentType: 'image/webp',
        contentDisposition: 'inline',
        cacheControl: 'private, max-age=0',
      },
    });
  });

  it('fails closed when R2 omits or changes a requested checksum attestation', async () => {
    const expectedSha256 = 'ab'.repeat(32);
    const pathname = 'packages/fixture/private/image.webp' as ServerOwnedBlobPathname;
    const write = (privateBucket: R2Bucket) => createWorkshopR2BlobPlatform(config, {
      public: bucket(),
      private: privateBucket,
    }).privateStore.put({
      pathname,
      body: Buffer.from('data'),
      contentType: 'image/webp',
      cacheControlMaxAge: 0,
      maximumSizeInBytes: 4,
      expectedSha256,
    });

    await expect(write(bucket({
      put: vi.fn(async (key: string) => object(key, {
        checksums: checksums(),
        httpMetadata: { contentType: 'image/webp' },
      })),
    }))).rejects.toBeInstanceOf(WorkshopBlobProtocolError);
    await expect(write(bucket({
      put: vi.fn(async (key: string) => object(key, {
        checksums: checksums('cd'.repeat(32)),
        httpMetadata: { contentType: 'image/webp' },
      })),
    }))).rejects.toBeInstanceOf(WorkshopBlobProtocolError);
  });

  it('maps immutable conflicts and rejects oversized bodies before R2 I/O', async () => {
    const put = vi.fn(async () => null);
    const platform = createWorkshopR2BlobPlatform(config, {
      public: bucket({ put }),
      private: bucket(),
    });
    const pathname = 'packages/fixture/object.json' as ServerOwnedBlobPathname;

    await expect(platform.publicStore.put({
      pathname,
      body: Buffer.from('data'),
      contentType: 'application/json',
      cacheControlMaxAge: 60,
      maximumSizeInBytes: 4,
    })).rejects.toBeInstanceOf(WorkshopBlobPreconditionFailedError);

    await expect(platform.publicStore.put({
      pathname,
      body: Buffer.from('too large'),
      contentType: 'application/json',
      cacheControlMaxAge: 60,
      maximumSizeInBytes: 4,
    })).rejects.toBeInstanceOf(WorkshopBlobProtocolError);
    expect(put).toHaveBeenCalledOnce();
  });

  it('uses conditional create and CAS for the private Registry pointer', async () => {
    const pathname = buildRegistryCurrentBlobPathname();
    const put = vi.fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(object(pathname, {
        httpMetadata: {
          contentType: 'application/json',
          contentDisposition: 'inline',
          cacheControl: 'private, max-age=0',
        },
      }));
    const pointer = createWorkshopR2RegistryCurrentPointerStore(
      config,
      bucket({ put }),
    );
    const input = {
      body: Buffer.from('{}'),
      contentType: 'application/json' as const,
      cacheControlMaxAge: 0,
      maximumSizeInBytes: 2,
    };

    await expect(pointer.createIfAbsent(input)).resolves.toEqual({
      status: 'conflict',
    });
    await expect(pointer.compareAndSwap({
      ...input,
      expectedEtag: '"etag-v1"',
    })).resolves.toMatchObject({ status: 'swapped' });

    expect(put.mock.calls[0]?.[2]).toMatchObject({
      onlyIf: { etagDoesNotMatch: '*' },
    });
    expect(put.mock.calls[1]?.[2]).toMatchObject({
      onlyIf: { etagMatches: 'etag-v1' },
    });
  });
});
