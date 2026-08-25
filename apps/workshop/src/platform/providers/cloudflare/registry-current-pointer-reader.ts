import 'server-only';

import { env } from 'cloudflare:workers';

import {
  readRegistryCurrentPointerStream,
  type WorkshopRegistryCurrentPointerReaderPort,
} from '@/platform/blob/server/registry-current-pointer-reader';

const REGISTRY_CURRENT_POINTER_PATHNAME = 'workshop-static/registry/v1/current.json';

function abortReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error
    ? signal.reason
    : new DOMException('Operation aborted', 'AbortError');
}

function settleWithinSignal<Value>(
  operation: Promise<Value>,
  signal: AbortSignal,
): Promise<Value> {
  if (signal.aborted) return Promise.reject(abortReason(signal));
  return new Promise((resolve, reject) => {
    const abort = () => reject(abortReason(signal));
    signal.addEventListener('abort', abort, { once: true });
    void operation.then(resolve, reject).finally(() => {
      signal.removeEventListener('abort', abort);
    });
  });
}

/** Cloudflare read-only binding leaf; no R2 put/delete capability enters its closure. */
export function createWorkshopRegistryCurrentPointerReader():
WorkshopRegistryCurrentPointerReaderPort {
  return Object.freeze({
    async readFresh(options) {
      const object = await settleWithinSignal(
        env.WORKSHOP_PRIVATE_OBJECTS.get(REGISTRY_CURRENT_POINTER_PATHNAME),
        options.signal,
      );
      if (object === null) return null;
      if (
        object.key !== REGISTRY_CURRENT_POINTER_PATHNAME
        || object.httpMetadata?.contentType !== 'application/json'
        || !Number.isSafeInteger(object.size)
        || object.size <= 0
      ) {
        void object.body.cancel().catch(() => undefined);
        throw new TypeError('Registry pointer provider object is invalid');
      }
      return readRegistryCurrentPointerStream(
        object.body as ReadableStream<Uint8Array>,
        object.size,
        options,
      );
    },
  });
}
