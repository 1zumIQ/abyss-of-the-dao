import { describe, expect, it, vi } from 'vitest';

import {
  buildRegistryCurrentBlobPathname,
  type ServerOwnedBlobPathname,
} from '@daoyuan/blob/workshop';

import {
  createWorkshopR2BlobPlatform,
  createWorkshopR2RegistryCurrentPointerStore,
} from './r2-blob-adapter';
import {
  WorkshopBlobPreconditionFailedError,
} from '@daoyuan/blob/workshop/server/errors';
import type { WorkshopR2RuntimeConfig } from '@daoyuan/blob/workshop/server/r2-runtime-config';
import { readFailureKind } from '@daoyuan/effect-kit/failure-run';
import { makeTestRunner } from '@daoyuan/effect-kit/testing';

const config = Object.freeze({
  environment: 'preview',
  publicOrigin: 'https://workshop-objects.daoyuan.example',
  accountId: 'a'.repeat(32),
  publicBucketName: 'daoyuan-workshop-preview-public',
  privateBucketName: 'daoyuan-workshop-preview-private',
  accessKeyId: 'r2-access-key-id',
  secretAccessKey: 'r2-secret-access-key',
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
  it('does not release a reusable-pathname deletion while the R2 mutation is in flight', async () => {
    const test = makeTestRunner();
    try {
      let complete!: () => void;
      const mutation = new Promise<void>((resolve) => { complete = resolve; });
      const platform = createWorkshopR2BlobPlatform(config, {
        public: bucket(),
        private: bucket({ delete: () => mutation }),
      }, { runner: test.runner });
      const settled = vi.fn();
      const pathname = 'packages/fixture/reusable.json' as ServerOwnedBlobPathname;
      const deleting = platform.privateStore.delete(pathname, { waitForCompletion: true })
        .then(settled, settled);

      await test.advance('45 seconds');
      expect(settled).not.toHaveBeenCalled();
      complete();
      await deleting;
      expect(settled).toHaveBeenCalledExactlyOnceWith(undefined);
    } finally {
      await test.dispose();
    }
  });

  it('waits for an issued Publication PUT instead of leaving it active after a local timeout', async () => {
    const test = makeTestRunner();
    try {
      const pathname = 'packages/fixture/artifact.dymod' as ServerOwnedBlobPathname;
      let finish!: (result: R2Object) => void;
      const mutation = new Promise<R2Object>((resolve) => { finish = resolve; });
      const platform = createWorkshopR2BlobPlatform(config, {
        public: bucket(),
        private: bucket({ put: () => mutation }),
      }, { runner: test.runner });
      const settled = vi.fn();
      const pending = platform.privateStore.put({
        pathname,
        body: Buffer.from('test'),
        contentType: 'application/json',
        cacheControlMaxAge: 60,
        maximumSizeInBytes: 4,
        waitForCompletion: true,
      }).then(settled, settled);
      await test.advance('45 seconds');
      expect(settled).not.toHaveBeenCalled();
      finish(object(pathname));
      await pending;
      expect(settled).toHaveBeenCalledWith(expect.objectContaining({ pathname, etag: 'etag-v1' }));
    } finally {
      await test.dispose();
    }
  });

  it.each([2, 5])('reports declared and received bytes when an R2 body has %s bytes instead of 4', async (receivedBytes) => {
    const pathname = 'packages/fixture/object.json' as ServerOwnedBlobPathname;
    const platform = createWorkshopR2BlobPlatform(config, {
      public: bucket({
        get: async () => ({
          ...object(pathname),
          body: new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new Uint8Array(receivedBytes));
              controller.close();
            },
          }),
        }),
      }),
      private: bucket(),
    });
    const read = await platform.publicStore.get(pathname);

    await expect(new Response(read!.stream).arrayBuffer()).rejects.toMatchObject({
      code: 'WORKSHOP_BLOB_PROTOCOL_INVALID',
      declaredSizeInBytes: 4,
      bytesRead: receivedBytes,
    });
  });

  it('reports partial byte progress when an R2 body times out', async () => {
    const test = makeTestRunner();
    try {
      const pathname = 'packages/fixture/object.json' as ServerOwnedBlobPathname;
      const platform = createWorkshopR2BlobPlatform(config, {
        public: bucket({
          get: async () => ({
            ...object(pathname),
            body: new ReadableStream<Uint8Array>({
              start(controller) { controller.enqueue(new Uint8Array(2)); },
            }),
          }),
        }),
        private: bucket(),
      }, { runner: test.runner });
      const read = await platform.publicStore.get(pathname, { bodyTimeoutMs: 100 });
      const pending = expect(new Response(read!.stream).arrayBuffer()).rejects.toMatchObject({
        code: 'WORKSHOP_BLOB_BODY_TIMEOUT',
        timeoutMs: 100,
        declaredSizeInBytes: 4,
        bytesRead: 2,
      });
      await test.advance(100);
      await pending;
    } finally {
      await test.dispose();
    }
  });

  it('settles consumer cancellation without waiting for a stalled R2 body cancel', async () => {
    const test = makeTestRunner();
    try {
      const pathname = 'packages/fixture/object.json' as ServerOwnedBlobPathname;
      const sourceCancel = vi.fn(() => new Promise<void>(() => undefined));
      const platform = createWorkshopR2BlobPlatform(config, {
        public: bucket({
          get: async () => ({
            ...object(pathname),
            body: new ReadableStream<Uint8Array>({ cancel: sourceCancel }),
          }),
        }),
        private: bucket(),
      }, { runner: test.runner });
      const read = await platform.publicStore.get(pathname, { bodyTimeoutMs: 100 });

      await read!.stream.cancel('consumer done');
      // The cancel released the body deadline: passing it cancels nothing more.
      await test.advance(100);
      expect(sourceCancel).toHaveBeenCalledExactlyOnceWith('consumer done');
    } finally {
      await test.dispose();
    }
  });

  it('releases the body deadline and caller signal when an R2 body overflows', async () => {
    const test = makeTestRunner();
    try {
      const pathname = 'packages/fixture/object.json' as ServerOwnedBlobPathname;
      const { signal } = new AbortController();
      const added = vi.spyOn(signal, 'addEventListener');
      const removed = vi.spyOn(signal, 'removeEventListener');
      const sourceCancel = vi.fn(() => new Promise<void>(() => undefined));
      const platform = createWorkshopR2BlobPlatform(config, {
        public: bucket({
          get: async () => ({
            ...object(pathname),
            body: new ReadableStream<Uint8Array>({
              start(controller) { controller.enqueue(new Uint8Array(5)); },
              cancel: sourceCancel,
            }),
          }),
        }),
        private: bucket(),
      }, { runner: test.runner });
      const read = await platform.publicStore.get(pathname, { bodyTimeoutMs: 100, signal });

      await expect(new Response(read!.stream).arrayBuffer()).rejects.toMatchObject({
        code: 'WORKSHOP_BLOB_PROTOCOL_INVALID',
        declaredSizeInBytes: 4,
        bytesRead: 5,
      });
      // The overflow released the body deadline: passing it cancels nothing more.
      await test.advance(100);
      expect(sourceCancel).toHaveBeenCalledOnce();
      expect(added).toHaveBeenCalled();
      expect(removed.mock.calls.map(([, listener]) => listener))
        .toEqual(added.mock.calls.map(([, listener]) => listener));
    } finally {
      await test.dispose();
    }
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
    }))).rejects.toMatchObject({ boundary: 'provider', reason: 'checksum_missing' });
    await expect(write(bucket({
      put: vi.fn(async (key: string) => object(key, {
        checksums: checksums('cd'.repeat(32)),
        httpMetadata: { contentType: 'image/webp' },
      })),
    }))).rejects.toSatisfy((error) => readFailureKind(error) === 'failure' && (error as { reason: string }).reason === 'checksum_mismatch');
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
    })).rejects.toSatisfy((error) => readFailureKind(error) === 'defect' && (error as { reason: string }).reason === 'write_size_invalid');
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

    // A caller can reuse a swap object. Its etag must never turn a create into an overwrite.
    const swap = { ...input, expectedEtag: '"etag-v1"' };
    await expect(pointer.createIfAbsent(swap)).resolves.toEqual({ status: 'conflict' });
    await expect(pointer.compareAndSwap(swap)).resolves.toMatchObject({ status: 'swapped' });

    expect(put.mock.calls[0]?.[2]).toMatchObject({
      onlyIf: { etagDoesNotMatch: '*' },
    });
    expect(put.mock.calls[1]?.[2]).toMatchObject({
      onlyIf: { etagMatches: 'etag-v1' },
    });
  });
});
