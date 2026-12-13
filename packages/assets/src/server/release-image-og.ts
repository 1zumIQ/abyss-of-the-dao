import 'server-only';

import { createHash } from 'node:crypto';

import * as Effect from 'effect/Effect';

import {
  buildReleaseImageOgBlobPathname,
  type ServerOwnedBlobPathname,
  type WorkshopBlobStorePort,
} from '@daoyuan/blob/workshop';
import { WorkshopBlobPreconditionFailedError } from '@daoyuan/blob/workshop/server/errors';
import { managedImageOgSize, type ManagedImageSize } from '@daoyuan/content/images';
import { parseWorkshopDymodReleaseAssetPathname } from '@daoyuan/content/workshop-identity/release-object-pathname';
import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

export const RELEASE_IMAGE_OG_CONTENT_TYPE = 'image/jpeg';
/** Far above a 512 by 2048 JPEG at the profile quality. */
export const RELEASE_IMAGE_OG_MAX_BYTES = 4 * 1024 * 1024;
const RELEASE_IMAGE_OG_CACHE_CONTROL_MAX_AGE = 365 * 24 * 60 * 60;

/**
 * Executes the shared OG profile on one normalized image: a JPEG of exactly
 * `size` at the profile quality. Workshop's provider implements it with the
 * Images binding.
 */
export type ReleaseImageOgDeriver = (
  source: Uint8Array,
  size: ManagedImageSize,
  options: Readonly<{ signal?: AbortSignal }>,
) => Promise<Uint8Array>;

export type ReleaseImageOgSource = Readonly<{
  /** The published image's pathname in the public store. */
  pathname: string;
  byteLength: number;
  width: number;
  height: number;
}>;

type ReleaseImageOgFailure =
  | 'SOURCE_MISSING'
  | 'SOURCE_MISMATCH'
  | 'DERIVATIVE_INVALID'
  | 'STORED_OBJECT_INVALID';

export class ReleaseImageOgError extends Error {
  constructor(readonly code: ReleaseImageOgFailure, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ReleaseImageOgError';
  }
}

const JPEG_FRAME_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

/** The frame size a JPEG declares, or null when the bytes are not a JPEG with a frame header. */
export function readJpegSize(bytes: Uint8Array): ManagedImageSize | null {
  if (bytes.byteLength < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;
  while (offset + 4 <= bytes.byteLength) {
    if (bytes[offset] !== 0xff) return null;
    const marker = bytes[offset + 1]!;
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    const length = view.getUint16(offset + 2);
    if (length < 2) return null;
    if (JPEG_FRAME_MARKERS.has(marker)) {
      if (offset + 9 > bytes.byteLength) return null;
      const height = view.getUint16(offset + 5);
      const width = view.getUint16(offset + 7);
      return width > 0 && height > 0 ? { width, height } : null;
    }
    // Entropy-coded data follows a scan header; a frame header never comes after it.
    if (marker === 0xda) return null;
    offset += 2 + length;
  }
  return null;
}

function readAll(stream: ReadableStream<Uint8Array>, expectedBytes: number): Effect.Effect<Uint8Array | null, unknown> {
  return Effect.acquireUseRelease(
    Effect.sync(() => stream.getReader()),
    (reader) => Effect.gen(function* () {
      const bytes = new Uint8Array(expectedBytes);
      let size = 0;
      for (;;) {
        const next = yield* portStep(() => reader.read());
        if (next.done) break;
        if (size + next.value.byteLength > expectedBytes) {
          yield* portStep(() => reader.cancel());
          return null;
        }
        bytes.set(next.value, size);
        size += next.value.byteLength;
      }
      return size === expectedBytes ? bytes : null;
    }),
    (reader) => Effect.sync(() => reader.releaseLock()),
  );
}

const prepareOg = Effect.fn('assets.prepare-release-image-og')(function* (input: Readonly<{
  publicStore: Pick<WorkshopBlobStorePort<'public'>, 'head' | 'get' | 'put'>;
  image: ReleaseImageOgSource;
  derive: ReleaseImageOgDeriver;
  signal?: AbortSignal;
}>) {
  const { publicStore, image, derive, signal } = input;
  const { sha256 } = parseWorkshopDymodReleaseAssetPathname(image.pathname);
  const pathname = buildReleaseImageOgBlobPathname(image.pathname);

  const existing = yield* portStep(() => publicStore.head(pathname, { signal }));
  if (existing !== null) {
    if (existing.contentType !== RELEASE_IMAGE_OG_CONTENT_TYPE || existing.size <= 0) {
      return yield* Effect.fail(new ReleaseImageOgError('STORED_OBJECT_INVALID', 'The stored OG object is not a JPEG'));
    }
    return 'reused' as const;
  }

  const source = yield* portStep(() => publicStore.get(image.pathname as ServerOwnedBlobPathname, { signal }));
  if (source === null) {
    return yield* Effect.fail(new ReleaseImageOgError('SOURCE_MISSING', 'The published image is not in the public store'));
  }
  const bytes = yield* readAll(source.stream, image.byteLength);
  if (bytes === null || createHash('sha256').update(bytes).digest('hex') !== sha256) {
    return yield* Effect.fail(
      new ReleaseImageOgError('SOURCE_MISMATCH', 'The published image does not match its content identity'),
    );
  }

  const size = managedImageOgSize(image);
  const derived = yield* portStep(() => derive(bytes, size, { signal }));
  const derivedSize = readJpegSize(derived);
  if (
    derived.byteLength > RELEASE_IMAGE_OG_MAX_BYTES
    || derivedSize?.width !== size.width
    || derivedSize.height !== size.height
  ) {
    return yield* Effect.fail(new ReleaseImageOgError(
      'DERIVATIVE_INVALID',
      `The derived OG image is not a ${size.width}x${size.height} JPEG within its byte limit`,
    ));
  }

  return yield* portStep(() => publicStore.put({
    pathname,
    body: Buffer.from(derived.buffer, derived.byteOffset, derived.byteLength),
    contentType: RELEASE_IMAGE_OG_CONTENT_TYPE,
    cacheControlMaxAge: RELEASE_IMAGE_OG_CACHE_CONTROL_MAX_AGE,
    maximumSizeInBytes: RELEASE_IMAGE_OG_MAX_BYTES,
    signal,
  })).pipe(
    Effect.as('created' as const),
    Effect.catchIf(
      (error) => error instanceof WorkshopBlobPreconditionFailedError,
      () => Effect.succeed('reused' as const),
    ),
  );
});

/**
 * Makes sure the OG derivative of one published image exists in the public
 * store. Its name comes from the image's content identity and the OG profile,
 * and its size from the profile alone, so an existing object is the result of
 * an earlier preparation and is reused. Safe to repeat and to race: the store
 * never overwrites, and whoever loses the write finds the winner's object.
 */
export const prepareReleaseImageOg: (input: Parameters<typeof prepareOg>[0]) => Promise<'reused' | 'created'> =
  promiseFunction(prepareOg);
