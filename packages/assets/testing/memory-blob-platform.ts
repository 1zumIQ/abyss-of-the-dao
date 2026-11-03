import { createHash } from 'node:crypto';

import type {
  ServerOwnedBlobPathname,
  WorkshopBlobMetadata,
  WorkshopBlobPlatformPort,
  WorkshopBlobRead,
} from '@daoyuan/blob/workshop';

type StoredBlob = Readonly<{
  bytes: Buffer;
  metadata: WorkshopBlobMetadata;
}>;

export function createMemoryBlobPlatform() {
  const objects = new Map<string, StoredBlob>();

  function metadata(pathname: string, bytes: Buffer, contentType: string): WorkshopBlobMetadata {
    return Object.freeze({
      pathname,
      url: `https://private-blob.example/${pathname}`,
      contentType,
      contentDisposition: 'inline',
      cacheControl: 'private, no-store',
      etag: createHash('sha256').update(bytes).digest('hex'),
      size: bytes.byteLength,
      uploadedAt: new Date(),
    });
  }

  const privateStore = {
    access: 'private' as const,
    async get(pathname: ServerOwnedBlobPathname): Promise<WorkshopBlobRead | null> {
      const object = objects.get(pathname);
      if (!object) return null;
      return {
        metadata: object.metadata,
        stream: new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(object.bytes);
            controller.close();
          },
        }),
      };
    },
    async head(pathname: ServerOwnedBlobPathname) {
      return objects.get(pathname)?.metadata ?? null;
    },
    async put(input: {
      pathname: ServerOwnedBlobPathname;
      body: string | Buffer | Blob | ArrayBuffer;
      contentType: string;
    }) {
      if (objects.has(input.pathname)) throw new Error('immutable object already exists');
      const bytes = Buffer.isBuffer(input.body)
        ? Buffer.from(input.body)
        : Buffer.from(await new Blob([input.body]).arrayBuffer());
      const storedMetadata = metadata(input.pathname, bytes, input.contentType);
      objects.set(input.pathname, { bytes, metadata: storedMetadata });
      return {
        pathname: input.pathname,
        url: storedMetadata.url,
        contentType: storedMetadata.contentType,
        contentDisposition: storedMetadata.contentDisposition,
        etag: storedMetadata.etag,
        verifiedSha256: createHash('sha256').update(bytes).digest('hex'),
      };
    },
    async delete(pathname: ServerOwnedBlobPathname) {
      objects.delete(pathname);
    },
  };
  const platform = {
    environment: 'preview' as const,
    privateStore,
    publicStore: {
      ...privateStore,
      access: 'public' as const,
      async put() {
        throw new Error('public store is not used by this integration test');
      },
    },
  } as unknown as WorkshopBlobPlatformPort;

  return {
    platform,
    pathnames: () => [...objects.keys()],
  };
}
