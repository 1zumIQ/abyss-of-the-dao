import 'server-only';

import { createHash } from 'node:crypto';

import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';

import {
  buildPrivateEntryContentBlobPathname,
  readWorkshopBlobWithinLimit,
  type WorkshopBlobOperationOptions,
  type WorkshopBlobReadStorePort,
} from '@daoyuan/blob/workshop';
import {
  entryContentResourceSchemaV1,
  WORKSHOP_ENTRY_CONTENT_MAX_BYTES,
  WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
  type EntryContentResolver,
  type EntryContentResourceV1,
  entryContentSourceKey,
  type EntryContentSourceIdentity,
} from '@daoyuan/domain/entry-content/resource';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { portStep } from '@daoyuan/effect-kit/ports';
import { fork, runPromise } from '@daoyuan/effect-kit/run';

/** The object is missing or the provider failed; a retry may succeed. */
export class EntryContentUnavailableError extends Error {
  override readonly name = 'EntryContentUnavailableError';
}

/** The stored bytes do not match their recorded identity or contract. */
export class EntryContentIntegrityError extends Error {
  override readonly name = 'EntryContentIntegrityError';
}

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });
const RESOLVED_RESOURCE_CACHE_SIZE = 8;

const readVerifiedEntryContent = Effect.fn('assets.read-verified-entry-content')(function* (
  store: WorkshopBlobReadStorePort<'private'>,
  packageRecordId: string,
  source: EntryContentSourceIdentity,
  operationOptions?: WorkshopBlobOperationOptions,
) {
  const sha256 = /^sha256:([0-9a-f]{64})$/u.exec(source.blobId)?.[1];
  if (!sha256) return yield* Effect.fail(new EntryContentIntegrityError('Entry content blob ID is not a SHA-256 identity'));
  const pathname = buildPrivateEntryContentBlobPathname({ packageRecordId, sha256 });

  const object = yield* portStep(() => store.get(pathname, operationOptions)).pipe(
    Effect.mapError((cause) => new EntryContentUnavailableError('Entry content could not be read', { cause })),
  );
  if (!object) return yield* Effect.fail(new EntryContentUnavailableError('Entry content is not available'));
  if (
    object.metadata.pathname !== pathname
    || object.metadata.contentType !== WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE
    || object.metadata.size <= 0
    || object.metadata.size > WORKSHOP_ENTRY_CONTENT_MAX_BYTES
  ) {
    yield* portStep(() => object.stream.cancel());
    return yield* Effect.fail(new EntryContentIntegrityError('Entry content metadata does not match its contract'));
  }

  const bytes = yield* portStep(() => readWorkshopBlobWithinLimit(object, object.metadata.size)).pipe(
    Effect.mapError((cause) => new EntryContentUnavailableError('Entry content could not be read', { cause })),
  );
  if (createHash('sha256').update(bytes).digest('hex') !== sha256) {
    return yield* Effect.fail(new EntryContentIntegrityError('Entry content does not match its SHA-256 identity'));
  }
  return yield* Effect.try({
    try: () => {
      const text = utf8Decoder.decode(bytes);
      const value = JSON.parse(text) as unknown;
      if (canonicalizeJson(value) !== text) throw new TypeError('Entry content is not canonical JSON');
      return entryContentResourceSchemaV1.parse(value);
    },
    catch: (cause) => new EntryContentIntegrityError('Entry content is not a valid canonical entry resource', { cause }),
  });
});

/**
 * The resolver of one operation over one package's private store. Objects are
 * content-addressed under the package, so a reference can only resolve its
 * own package's bytes. Keep only a small batch of recently resolved resources:
 * materialization owns the effective entries, not all original resource bodies.
 */
export function createEntryContentResolver(options: Readonly<{
  privateStore: WorkshopBlobReadStorePort<'private'>;
  packageRecordId: string;
  operationOptions?: WorkshopBlobOperationOptions;
}>): EntryContentResolver {
  // One shared read per resource: a caller that stops waiting leaves it running for the others.
  const resolved = new Map<string, Fiber.Fiber<EntryContentResourceV1, unknown>>();
  return Object.freeze({
    read(source: EntryContentSourceIdentity): Promise<EntryContentResourceV1> {
      const key = entryContentSourceKey(source);
      let pending = resolved.get(key);
      if (!pending) {
        if (resolved.size >= RESOLVED_RESOURCE_CACHE_SIZE) resolved.delete(resolved.keys().next().value!);
        let started = false;
        let failedEarly = false;
        const read: Fiber.Fiber<EntryContentResourceV1, unknown> = fork(
          readVerifiedEntryContent(options.privateStore, options.packageRecordId, source, options.operationOptions),
          {
            // A failed read is not cached, so a later operation can retry it;
            // its callers receive the failure when they join it. A read that
            // fails before its first async step is reported during `fork`,
            // before `read` exists.
            onFailure: () => {
              if (!started) failedEarly = true;
              else if (resolved.get(key) === read) resolved.delete(key);
            },
          },
        );
        started = true;
        pending = read;
        if (!failedEarly) resolved.set(key, read);
      }
      return runPromise(Fiber.join(pending));
    },
  });
}
