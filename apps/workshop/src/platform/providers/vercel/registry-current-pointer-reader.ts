import 'server-only';

import { get as getBlob } from '@vercel/blob';
import { z } from 'zod';

import {
  readRegistryCurrentPointerStream,
  type WorkshopRegistryCurrentPointerReaderPort,
} from '@/platform/blob/server/registry-current-pointer-reader';
import {
  resolveWorkshopRuntimeBlobConfig,
} from '@/platform/blob/server/runtime-config';

const REGISTRY_CURRENT_POINTER_PATHNAME = 'workshop-static/registry/v1/current.json';
const readableStreamSchema = z.custom<ReadableStream<Uint8Array>>(
  (value) => value instanceof ReadableStream,
);
const pointerResultSchema = z.object({
  statusCode: z.literal(200),
  stream: readableStreamSchema,
  blob: z.object({
    pathname: z.literal(REGISTRY_CURRENT_POINTER_PATHNAME),
    contentType: z.literal('application/json'),
    size: z.number().int().positive().safe(),
  }),
});

/** Vercel read-only Blob leaf; the SDK write and delete operations are not imported. */
export function createWorkshopRegistryCurrentPointerReader():
WorkshopRegistryCurrentPointerReaderPort {
  let privateToken: string | undefined;
  return Object.freeze({
    async readFresh(options) {
      privateToken ??= resolveWorkshopRuntimeBlobConfig().privateToken;
      const raw = await getBlob(REGISTRY_CURRENT_POINTER_PATHNAME, {
        access: 'private',
        token: privateToken,
        useCache: false,
        headers: { 'accept-encoding': 'identity' },
        abortSignal: options.signal,
      });
      if (raw === null || raw.statusCode === 304) return null;
      const parsed = pointerResultSchema.safeParse(raw);
      if (!parsed.success) {
        if (typeof raw === 'object' && raw !== null && 'stream' in raw) {
          const stream = readableStreamSchema.safeParse(raw.stream);
          if (stream.success) void stream.data.cancel().catch(() => undefined);
        }
        throw new TypeError('Registry pointer provider object is invalid');
      }
      return readRegistryCurrentPointerStream(
        parsed.data.stream,
        parsed.data.blob.size,
        options,
      );
    },
  });
}
