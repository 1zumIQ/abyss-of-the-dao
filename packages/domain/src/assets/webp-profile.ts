import * as z from 'zod';

/** Each container invariant of a Workshop WebP, in the order it is checked. */
export const workshopWebpProfileViolationSchema = z.enum([
  'container_length',
  'chunk_boundary',
  'animation',
  'metadata',
  'payload_count',
  'lossy_payload',
]);

export type WorkshopWebpProfileViolation = z.infer<
  typeof workshopWebpProfileViolationSchema
>;

// Diagnostics name at most this many chunks, far more than a valid WebP holds.
const MAX_REPORTED_CHUNKS = 16;
const VP8X_ANIMATION_FLAG = 0x02;
const VP8X_XMP_FLAG = 0x04;
const VP8X_EXIF_FLAG = 0x08;
// ICC profiles stay: removing one would change how the pixels are interpreted.
const REMOVABLE_METADATA_CHUNKS: ReadonlySet<string> = new Set(['EXIF', 'XMP ']);
const METADATA_CHUNKS: ReadonlySet<string> = new Set([...REMOVABLE_METADATA_CHUNKS, 'ICCP']);

const workshopWebpProfileErrors = new WeakSet<object>();

/**
 * A WebP that breaks one Workshop container invariant. `chunks` names the RIFF
 * chunks in file order as label-safe FourCCs (trailing spaces trimmed, any other
 * identifier as hex), so a report never carries image bytes.
 */
export class WorkshopWebpProfileError extends TypeError {
  readonly chunks: readonly string[];

  constructor(
    readonly violation: WorkshopWebpProfileViolation,
    chunks: readonly string[],
    options?: ErrorOptions,
  ) {
    super(`WebP ${violation} does not match the Workshop profile`, options);
    this.name = 'WorkshopWebpProfileError';
    this.chunks = Object.freeze(chunks.slice(0, MAX_REPORTED_CHUNKS));
    workshopWebpProfileErrors.add(this);
  }
}

export function isAuthenticWorkshopWebpProfileError(
  error: unknown,
): error is WorkshopWebpProfileError {
  return typeof error === 'object'
    && error !== null
    && workshopWebpProfileErrors.has(error);
}

type WebpChunk = Readonly<{
  fourCC: string;
  offset: number;
  dataOffset: number;
  length: number;
  end: number;
}>;

function ascii(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + 4));
}

function uint32(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0, true);
}

function chunkLabel(fourCC: string): string {
  if (/^[A-Za-z0-9]+ *$/u.test(fourCC)) return fourCC.trimEnd();
  return `0x${Array.from(fourCC, (character) => (
    character.charCodeAt(0).toString(16).padStart(2, '0')
  )).join('')}`;
}

function profileError(
  violation: WorkshopWebpProfileViolation,
  chunks: readonly WebpChunk[],
): WorkshopWebpProfileError {
  return new WorkshopWebpProfileError(
    violation,
    chunks.map(({ fourCC }) => chunkLabel(fourCC)),
  );
}

function readWebpChunks(bytes: Uint8Array): readonly WebpChunk[] {
  if (
    bytes.byteLength < 12
    || ascii(bytes, 0) !== 'RIFF'
    || ascii(bytes, 8) !== 'WEBP'
    || uint32(bytes, 4) + 8 !== bytes.byteLength
  ) {
    throw profileError('container_length', []);
  }

  const chunks: WebpChunk[] = [];
  let offset = 12;
  while (offset + 8 <= bytes.byteLength) {
    const length = uint32(bytes, offset + 4);
    const dataOffset = offset + 8;
    const end = dataOffset + length + (length % 2);
    chunks.push({ fourCC: ascii(bytes, offset), offset, dataOffset, length, end });
    if (dataOffset + length > bytes.byteLength) {
      throw profileError('chunk_boundary', chunks);
    }
    offset = end;
  }
  if (offset !== bytes.byteLength) throw profileError('chunk_boundary', chunks);
  return chunks;
}

function vp8xFlags(bytes: Uint8Array, chunk: WebpChunk): number {
  return chunk.fourCC === 'VP8X' && chunk.length > 0 ? bytes[chunk.dataOffset]! : 0;
}

/**
 * Verifies the container-level invariants shared by every Workshop WebP and
 * throws a {@link WorkshopWebpProfileError} naming the first one broken.
 * Persistence consumers independently own any required full pixel decode.
 */
export function assertWorkshopWebpContainer(
  bytes: Uint8Array,
  options: Readonly<{ lossless: boolean }>,
): void {
  const chunks = readWebpChunks(bytes);
  const count = (fourCC: string) => chunks.filter((chunk) => chunk.fourCC === fourCC).length;

  if (chunks.some((chunk) => (
    chunk.fourCC === 'ANIM'
    || chunk.fourCC === 'ANMF'
    || (vp8xFlags(bytes, chunk) & VP8X_ANIMATION_FLAG) !== 0
  ))) {
    throw profileError('animation', chunks);
  }
  if (chunks.some((chunk) => METADATA_CHUNKS.has(chunk.fourCC))) {
    throw profileError('metadata', chunks);
  }
  if (count('VP8 ') + count('VP8L') !== 1) throw profileError('payload_count', chunks);
  if (options.lossless && count('VP8L') !== 1) throw profileError('lossy_payload', chunks);
}

/**
 * Removes the EXIF and XMP chunks of a well-formed WebP container and clears
 * their VP8X flags; image chunks are copied unchanged. Any other input is
 * returned as it is, for {@link assertWorkshopWebpContainer} to reject.
 */
export function stripWorkshopWebpMetadata(bytes: Uint8Array): Uint8Array {
  let chunks: readonly WebpChunk[];
  try {
    chunks = readWebpChunks(bytes);
  } catch {
    // Not a well-formed container: the assertion that follows names its fault.
    return bytes;
  }
  const kept = chunks.filter((chunk) => !REMOVABLE_METADATA_CHUNKS.has(chunk.fourCC));
  if (kept.length === chunks.length) return bytes;

  const stripped = new Uint8Array(
    kept.reduce((size, chunk) => size + chunk.end - chunk.offset, 12),
  );
  stripped.set(bytes.subarray(0, 12));
  new DataView(stripped.buffer).setUint32(4, stripped.byteLength - 8, true);
  let offset = 12;
  for (const chunk of kept) {
    stripped.set(bytes.subarray(chunk.offset, chunk.end), offset);
    if (vp8xFlags(bytes, chunk) !== 0) {
      stripped[offset + 8] = vp8xFlags(bytes, chunk) & ~(VP8X_EXIF_FLAG | VP8X_XMP_FLAG);
    }
    offset += chunk.end - chunk.offset;
  }
  return stripped;
}
