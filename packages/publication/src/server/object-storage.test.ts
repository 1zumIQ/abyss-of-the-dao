import { createHash } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import {
  buildReleaseImageBlobPathname,
  type PutWorkshopBlobInput,
  type WorkshopBlobMetadata,
  type WorkshopBlobStorePort,
} from '@daoyuan/blob/workshop';
import { WorkshopBlobPreconditionFailedError } from '@daoyuan/blob/workshop/server/errors';

import {
  deleteVerifiedPublicationObject,
  PublicationObjectStorageError,
  putImmutablePublicationObject,
  readVerifiedPublicationSource,
  verifyPublicationObjectStream,
  type PublicationPublicBlobIdentity,
} from './object-storage';

describe('immutable publication stream identity', () => {
  const body = Buffer.from('Published bytes with Unicode: 雪😀');
  const identity = { sha256: createHash('sha256').update(body).digest('hex'), byteLength: body.byteLength };

  it('verifies raw bytes across arbitrary chunk boundaries', async () => {
    const stream = new ReadableStream<Uint8Array>({ start(controller) {
      for (const byte of body) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    } });
    await expect(verifyPublicationObjectStream(stream, identity)).resolves.toBeUndefined();
  });

  it.each([
    ['truncated', body.subarray(0, -1)],
    ['extra bytes', Buffer.concat([body, Buffer.from('extra')])],
    ['changed bytes', Buffer.from('X'.repeat(body.byteLength))],
  ])('rejects %s even with matching provider metadata', async (_name, bytes) => {
    const stream = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(bytes); controller.close(); } });
    await expect(verifyPublicationObjectStream(stream, identity)).rejects.toMatchObject({ code: 'OBJECT_IDENTITY_CONFLICT' });
  });
});

const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789abc';
const bytes = Buffer.from('immutable publication object');
const sha256 = createHash('sha256').update(bytes).digest('hex');
const pathname = buildReleaseImageBlobPathname({
  packageRecordId,
  version: '1.0.0',
  sha256,
});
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
  it('hostile-reads a frozen source through HEAD and GET', async () => {
    const fixture = createPublicStore({
      initial: { bytes, metadata: metadata() },
    });

    const verified = await readVerifiedPublicationSource(
      fixture.store,
      identity({ etag: 'etag-v1' }),
    );

    expect(verified.bytes).toEqual(bytes);
    expect(fixture.head).toHaveBeenCalledTimes(1);
    expect(fixture.get).toHaveBeenCalledTimes(1);
  });

  it('rejects a source whose bytes conflict with frozen identity', async () => {
    const fixture = createPublicStore({
      initial: {
        bytes: Buffer.from('different bytes'),
        metadata: metadata({ size: Buffer.byteLength('different bytes') }),
      },
    });

    await expect(readVerifiedPublicationSource(
      fixture.store,
      identity({ byteLength: Buffer.byteLength('different bytes') }),
    )).rejects.toMatchObject({
      code: 'OBJECT_IDENTITY_CONFLICT',
    });
  });

  it('recovers a lost immutable PUT response only after hostile readback', async () => {
    const fixture = createPublicStore({ losePutResponse: true });
    const validate = vi.fn<(
      body: Uint8Array,
      objectMetadata: WorkshopBlobMetadata,
    ) => Promise<void>>(async () => undefined);

    const verified = await putImmutablePublicationObject({
      store: fixture.store,
      identity: identity(),
      body: bytes,
      cacheControlMaxAge: 31_536_000,
      validate,
    });

    expect(fixture.put).toHaveBeenCalledTimes(1);
    expect(fixture.head).toHaveBeenCalledTimes(2);
    expect(fixture.get).toHaveBeenCalledTimes(1);
    expect(validate).toHaveBeenCalledWith(bytes, expect.objectContaining({ etag: 'etag-v1' }));
    expect(verified.destination).toEqual({
      pathname,
      url,
      downloadUrl,
      etag: 'etag-v1',
      contentType: 'image/webp',
      byteLength: bytes.byteLength,
    });
  });

  it('never overwrites an existing object with conflicting bytes', async () => {
    const fixture = createPublicStore({
      initial: {
        bytes: Buffer.from('different bytes'),
        metadata: metadata({ size: Buffer.byteLength('different bytes') }),
      },
    });

    await expect(putImmutablePublicationObject({
      store: fixture.store,
      identity: identity(),
      body: bytes,
      cacheControlMaxAge: 31_536_000,
    })).rejects.toBeInstanceOf(PublicationObjectStorageError);
    expect(fixture.put).not.toHaveBeenCalled();
  });

  it('rejects changed readback bytes before validating the frozen input', async () => {
    const fixture = createPublicStore({
      initial: { bytes: Buffer.from('X'.repeat(bytes.byteLength)), metadata: metadata() },
    });
    const validate = vi.fn();

    await expect(putImmutablePublicationObject({
      store: fixture.store,
      identity: identity(),
      body: bytes,
      cacheControlMaxAge: 31_536_000,
      validate,
    })).rejects.toMatchObject({ code: 'OBJECT_IDENTITY_CONFLICT' });
    expect(validate).not.toHaveBeenCalled();
  });

  it('rejects provider URL and download URL drift during readback', async () => {
    const fixture = createPublicStore({
      initial: {
        bytes,
        metadata: metadata({ downloadUrl: `${url}?download=0` }),
      },
    });

    await expect(putImmutablePublicationObject({
      store: fixture.store,
      identity: identity(),
      body: bytes,
      cacheControlMaxAge: 31_536_000,
    })).rejects.toMatchObject({ code: 'OBJECT_IDENTITY_CONFLICT' });
    expect(fixture.put).not.toHaveBeenCalled();
  });

  it('conditionally deletes verified bytes and confirms absence', async () => {
    const fixture = createPublicStore({
      initial: { bytes, metadata: metadata() },
    });

    await expect(deleteVerifiedPublicationObject({
      store: fixture.store,
      identity: identity({ etag: 'etag-v1' }),
    })).resolves.toEqual({ changed: true });
    expect(fixture.remove).toHaveBeenCalledWith(pathname, {
      signal: undefined,
      ifMatch: 'etag-v1',
    });
  });

  it('maps conditional-delete races and unconfirmed deletion', async () => {
    const race = createPublicStore({
      initial: { bytes, metadata: metadata() },
      deleteError: new WorkshopBlobPreconditionFailedError(),
    });
    await expect(deleteVerifiedPublicationObject({
      store: race.store,
      identity: identity({ etag: 'etag-v1' }),
    })).rejects.toMatchObject({ code: 'OBJECT_DELETE_RACE' });

    const unconfirmed = createPublicStore({
      initial: { bytes, metadata: metadata() },
      keepAfterDelete: true,
    });
    await expect(deleteVerifiedPublicationObject({
      store: unconfirmed.store,
      identity: identity({ etag: 'etag-v1' }),
    })).rejects.toMatchObject({ code: 'OBJECT_DELETE_UNCONFIRMED' });
  });
});
