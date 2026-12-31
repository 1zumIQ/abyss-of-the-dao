import {
  buildWorkshopDymodReleaseAssetPathnameV1,
} from '@daoyuan/content/workshop-identity/release-object-pathname';
import { createHash } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import {
  buildReleaseArtifactBlobPathname,
  type PutWorkshopBlobInput,
  type WorkshopBlobMetadata,
  type WorkshopBlobStorePort,
  asServerOwnedPathname,
} from '@daoyuan/blob/workshop';
import { WorkshopBlobPreconditionFailedError } from '@daoyuan/blob/workshop/server/errors';

import {
  deleteVerifiedPublicationObject,
  PublicationObjectStorageError,
  putImmutablePrivatePublicationObject,
  putImmutablePublicationObject,
  readVerifiedPublicationSource,
  type PublicationPublicBlobIdentity,
} from './object-storage';
import { runPromise } from '@daoyuan/effect-kit/run';

const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789abc';
const bytes = Buffer.from('immutable publication object');
const sha256 = createHash('sha256').update(bytes).digest('hex');
const pathname = asServerOwnedPathname(buildWorkshopDymodReleaseAssetPathnameV1({
  packageRecordId,
  version: '1.0.0',
  sha256,
}));
const url = `https://public.example/${pathname}`;
const downloadUrl = `${url}?download=1`;

type StoredObject = Readonly<{
  bytes: Buffer;
  metadata: WorkshopBlobMetadata<'public'>;
}>;

function metadata(overrides: Partial<WorkshopBlobMetadata<'public'>> = {}):
WorkshopBlobMetadata<'public'> {
  return Object.freeze({
    pathname,
    url,
    downloadUrl,
    contentType: 'image/webp',
    contentDisposition: 'inline',
    cacheControl: 'public, max-age=31536000',
    etag: 'etag-v1',
    size: bytes.byteLength,
    uploadedAt: new Date(0),
    ...overrides,
  });
}

function stream(body: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(Uint8Array.from(body));
      controller.close();
    },
  });
}

function createPublicStore(options: Readonly<{
  initial?: StoredObject | null;
  losePutResponse?: boolean;
  keepAfterDelete?: boolean;
  deleteError?: Error;
}> = {}) {
  let stored = options.initial ?? null;
  const get = vi.fn<WorkshopBlobStorePort<'public'>['get']>(async () => (
    stored === null
      ? null
      : { stream: stream(stored.bytes), metadata: stored.metadata }
  ));
  const head = vi.fn<WorkshopBlobStorePort<'public'>['head']>(async () => (
    stored?.metadata ?? null
  ));
  const put = vi.fn<WorkshopBlobStorePort<'public'>['put']>(
    async (input: PutWorkshopBlobInput) => {
      const body = Buffer.isBuffer(input.body)
        ? Buffer.from(input.body)
        : typeof input.body === 'string'
          ? Buffer.from(input.body)
          : input.body instanceof ArrayBuffer
            ? Buffer.from(input.body)
            : Buffer.from(await input.body.arrayBuffer());
      stored = Object.freeze({ bytes: body, metadata: metadata() });
      if (options.losePutResponse) throw new Error('provider response lost');
      return Object.freeze({
        pathname,
        url,
        downloadUrl,
        contentType: input.contentType,
        contentDisposition: 'inline',
        etag: 'etag-v1',
      });
    },
  );
  const remove = vi.fn<WorkshopBlobStorePort<'public'>['delete']>(
    async (_pathname, deleteOptions) => {
      if (options.deleteError) throw options.deleteError;
      if (deleteOptions?.ifMatch !== stored?.metadata.etag) {
        throw new WorkshopBlobPreconditionFailedError();
      }
      if (!options.keepAfterDelete) stored = null;
    },
  );
  return {
    store: Object.freeze({
      access: 'public' as const,
      get,
      head,
      put,
      delete: remove,
    }),
    get,
    head,
    put,
    remove,
  };
}

function identity(overrides: Partial<PublicationPublicBlobIdentity> = {}):
PublicationPublicBlobIdentity {
  return Object.freeze({
    pathname,
    sha256,
    byteLength: bytes.byteLength,
    contentType: 'image/webp',
    url,
    downloadUrl,
    ...overrides,
  });
}

describe('publication object storage', () => {
  it('reads and verifies a frozen source with one GET', async () => {
    const fixture = createPublicStore({
      initial: { bytes, metadata: metadata() },
    });

    const verified = await runPromise(readVerifiedPublicationSource(
      fixture.store,
      { ...identity(), etag: 'etag-v1' },
    ));

    expect(verified).toEqual({ bytes, sha256 });
    expect(fixture.head).not.toHaveBeenCalled();
    expect(fixture.get).toHaveBeenCalledTimes(1);
  });

  it('rejects a source whose bytes conflict with frozen identity', async () => {
    const fixture = createPublicStore({
      initial: {
        bytes: Buffer.from('different bytes'),
        metadata: metadata({ size: Buffer.byteLength('different bytes') }),
      },
    });

    await expect(runPromise(readVerifiedPublicationSource(
      fixture.store,
      { ...identity({ byteLength: Buffer.byteLength('different bytes') }), etag: 'etag-v1' },
    ))).rejects.toMatchObject({
      code: 'OBJECT_IDENTITY_CONFLICT',
      reason: 'digest-mismatch',
    });
  });

  it('keeps the metadata refusal when discarding the refused body also fails', async () => {
    const fixture = createPublicStore({ initial: { bytes, metadata: metadata() } });
    fixture.get.mockImplementationOnce(async () => ({
      stream: new ReadableStream({ cancel: () => { throw new Error('cancel failed'); } }),
      metadata: metadata({ etag: 'etag-v2' }),
    }));
    await expect(runPromise(readVerifiedPublicationSource(fixture.store, { ...identity(), etag: 'etag-v1' })))
      .rejects.toMatchObject({ code: 'OBJECT_IDENTITY_CONFLICT', reason: 'etag-mismatch' });
  });

  it('verifies a returned PUT with one GET of the version it wrote', async () => {
    const fixture = createPublicStore();

    await expect(runPromise(putImmutablePublicationObject({
      store: fixture.store, identity: identity(), body: bytes, cacheControlMaxAge: 31_536_000,
    }))).resolves.toMatchObject({ pathname, etag: 'etag-v1' });
    expect(fixture.head).toHaveBeenCalledOnce();
    expect(fixture.get).toHaveBeenCalledOnce();
  });

  it('refuses the same bytes under another version than the PUT returned', async () => {
    const fixture = createPublicStore();
    fixture.get.mockImplementationOnce(async () => ({
      stream: stream(bytes), metadata: metadata({ etag: 'another-write' }),
    }));

    await expect(runPromise(putImmutablePublicationObject({
      store: fixture.store, identity: identity(), body: bytes, cacheControlMaxAge: 31_536_000,
    }))).rejects.toMatchObject({ code: 'OBJECT_IDENTITY_CONFLICT', reason: 'etag-mismatch' });
  });

  it('recovers a lost immutable PUT response only after hostile readback', async () => {
    const fixture = createPublicStore({ losePutResponse: true });

    const verified = await runPromise(putImmutablePublicationObject({
      store: fixture.store,
      identity: identity(),
      body: bytes,
      cacheControlMaxAge: 31_536_000,
    }));

    expect(fixture.put).toHaveBeenCalledTimes(1);
    expect(fixture.head).toHaveBeenCalledTimes(2);
    expect(fixture.get).toHaveBeenCalledTimes(1);
    expect(verified).toEqual({
      pathname,
      url,
      downloadUrl,
      etag: 'etag-v1',
      contentType: 'image/webp',
      byteLength: bytes.byteLength,
    });
  });

  it.each([
    ['an existing object with conflicting bytes', {
      bytes: Buffer.from('different bytes'),
      metadata: metadata({ size: Buffer.byteLength('different bytes') }),
    }],
    ['readback bytes that differ from the written input', {
      bytes: Buffer.from('X'.repeat(bytes.byteLength)),
      metadata: metadata(),
    }],
    ['provider URL and download URL drift during readback', {
      bytes,
      metadata: metadata({ downloadUrl: `${url}?download=0` }),
    }],
  ] as const)('never overwrites %s', async (_name, initial) => {
    const fixture = createPublicStore({ initial });

    const rejection = runPromise(putImmutablePublicationObject({
      store: fixture.store,
      identity: identity(),
      body: bytes,
      cacheControlMaxAge: 31_536_000,
    }));
    await expect(rejection).rejects.toBeInstanceOf(PublicationObjectStorageError);
    await expect(rejection).rejects.toMatchObject({ code: 'OBJECT_IDENTITY_CONFLICT' });
    expect(fixture.put).not.toHaveBeenCalled();
  });

  it('recovers a private archive from exact readback and rejects changed or delegated destinations', async () => {
    const pathname = buildReleaseArtifactBlobPathname({ packageRecordId, version: '1.0.0' });
    const url = `https://private.example/${pathname}`;
    const { downloadUrl: _download, ...head } = metadata({ pathname, url, contentType: 'application/octet-stream' });
    const store: WorkshopBlobStorePort<'private'> = {
      access: 'private',
      head: vi.fn().mockResolvedValueOnce(null).mockResolvedValue(head),
      put: vi.fn().mockRejectedValue(new Error('Lost response')),
      get: async () => ({ metadata: head, stream: stream(bytes) }),
      delete: vi.fn(),
    };
    const write = (store: WorkshopBlobStorePort<'private'>) => runPromise(putImmutablePrivatePublicationObject({
      store,
      identity: { pathname, sha256, byteLength: bytes.byteLength, contentType: head.contentType },
      body: bytes,
      cacheControlMaxAge: 0,
    }));
    await expect(write(store)).resolves.toEqual({
      pathname, url, etag: head.etag, contentType: head.contentType, byteLength: bytes.byteLength,
    });
    for (const changed of [{ etag: 'another-write' }, { url: `${url}?token=temporary` }]) {
      await expect(write({
        ...store,
        get: async () => ({ metadata: { ...head, ...changed }, stream: stream(bytes) }),
      })).rejects.toMatchObject({ code: 'OBJECT_IDENTITY_CONFLICT' });
    }
    expect(store.put).toHaveBeenCalledOnce();
  });

  it('conditionally deletes verified bytes and confirms absence', async () => {
    const fixture = createPublicStore({
      initial: { bytes, metadata: metadata() },
    });

    await expect(runPromise(deleteVerifiedPublicationObject({
      store: fixture.store,
      identity: identity({ etag: 'etag-v1' }),
    }))).resolves.toEqual({ changed: true });
    expect(fixture.remove).toHaveBeenCalledWith(pathname, {
      signal: undefined,
      ifMatch: 'etag-v1',
    });
  });

  it.each([
    ['a conditional-delete race', { deleteError: new WorkshopBlobPreconditionFailedError() }, 'OBJECT_DELETE_RACE'],
    ['an unconfirmed deletion', { keepAfterDelete: true }, 'OBJECT_DELETE_UNCONFIRMED'],
  ] as const)('maps %s to %s', async (_name, options, code) => {
    const fixture = createPublicStore({ initial: { bytes, metadata: metadata() }, ...options });
    await expect(runPromise(deleteVerifiedPublicationObject({
      store: fixture.store,
      identity: identity({ etag: 'etag-v1' }),
    }))).rejects.toMatchObject({ code });
  });
});
