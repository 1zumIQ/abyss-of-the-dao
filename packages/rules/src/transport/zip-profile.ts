import {
  WORKSHOP_DYMOD_LIMITS,
  workshopDymodEntryByteLimit,
} from '@daoyuan/domain/dymod/contracts';
import { workshopDymodVerificationFailure } from './errors';

const END_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const END_BYTES = 22;
const CENTRAL_BYTES = 46;
const LOCAL_BYTES = 30;
const UTF8_FLAG = 0x0800;
const VERSION_NEEDED = 10;
const VERSION_MADE_BY = 0x0314;
const EXTERNAL_ATTRIBUTES = 0o100644 * 0x10000;
const DOS_EPOCH_DATE = 0x0021;
const ALLOWED_PAYLOAD_PATH =
  /^(?:(?:worldbooks|characters|regex)\/entry_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.json|README\.md|assets\/[a-z][a-z0-9_-]*\.css)$/u;

const decoder = new TextDecoder('utf-8', { fatal: true });
const encoder = new TextEncoder();

export type WorkshopDymodRawZipEntry = Readonly<{
  path: string;
  pathBytes: Uint8Array;
  crc32: number;
  byteLength: number;
  dataOffset: number;
}>;

export type WorkshopDymodRawZipProfile = Readonly<{
  entries: readonly WorkshopDymodRawZipEntry[];
}>;

function fail(): never {
  throw workshopDymodVerificationFailure();
}

function range(
  offset: number,
  length: number,
  upperBound: number,
): void {
  if (
    !Number.isSafeInteger(offset)
    || !Number.isSafeInteger(length)
    || offset < 0
    || length < 0
    || offset > upperBound
    || length > upperBound - offset
  ) {
    fail();
  }
}

function equal(left: Uint8Array, right: Uint8Array): boolean {
  return left.byteLength === right.byteLength
    && left.every((value, index) => value === right[index]);
}

function compareWorkshopDymodPaths(
  left: string,
  right: string,
): number {
  const leftBytes = encoder.encode(left);
  const rightBytes = encoder.encode(right);
  const shared = Math.min(leftBytes.byteLength, rightBytes.byteLength);
  for (let index = 0; index < shared; index += 1) {
    const difference = leftBytes[index]! - rightBytes[index]!;
    if (difference !== 0) return difference;
  }
  return leftBytes.byteLength - rightBytes.byteLength;
}

function path(raw: Uint8Array): string {
  let decoded: string;
  try {
    decoded = decoder.decode(raw);
  } catch {
    return fail();
  }
  if (
    !equal(encoder.encode(decoded), raw)
    || decoded.normalize('NFC') !== decoded
    || decoded.startsWith('/')
    || decoded.includes('\\')
    || decoded.includes('\0')
    || /[\u0000-\u001f\u007f]/u.test(decoded)
    || decoded.split('/').some(
      (segment) => segment === '' || segment === '.' || segment === '..',
    )
  ) {
    fail();
  }
  return decoded;
}

function metadata(input: Readonly<{
  versionNeeded: number;
  flags: number;
  compressionMethod: number;
  modTime: number;
  modDate: number;
  compressedSize: number;
  uncompressedSize: number;
}>): void {
  if (
    input.versionNeeded !== VERSION_NEEDED
    || input.flags !== UTF8_FLAG
    || input.compressionMethod !== 0
    || input.modTime !== 0
    || input.modDate !== DOS_EPOCH_DATE
    || input.compressedSize !== input.uncompressedSize
  ) {
    fail();
  }
}

export function inspectWorkshopDymodZipProfile(
  bytes: Uint8Array,
): WorkshopDymodRawZipProfile {
  if (
    !(bytes instanceof Uint8Array)
    || bytes.byteLength === 0
    || bytes.byteLength > WORKSHOP_DYMOD_LIMITS.artifactBytes
    || bytes.byteLength < END_BYTES
  ) {
    fail();
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const endOffset = bytes.byteLength - END_BYTES;
  if (view.getUint32(endOffset, true) !== END_SIGNATURE) fail();
  const diskNumber = view.getUint16(endOffset + 4, true);
  const centralDisk = view.getUint16(endOffset + 6, true);
  const entriesOnDisk = view.getUint16(endOffset + 8, true);
  const entryCount = view.getUint16(endOffset + 10, true);
  const centralSize = view.getUint32(endOffset + 12, true);
  const centralOffset = view.getUint32(endOffset + 16, true);
  const commentLength = view.getUint16(endOffset + 20, true);
  if (
    diskNumber !== 0
    || centralDisk !== 0
    || entriesOnDisk !== entryCount
    || entryCount === 0
    || entryCount === 0xffff
    || entryCount > WORKSHOP_DYMOD_LIMITS.archiveEntries
    || centralSize === 0xffffffff
    || centralOffset === 0xffffffff
    || commentLength !== 0
    || centralOffset + centralSize !== endOffset
  ) {
    fail();
  }

  const entries: WorkshopDymodRawZipEntry[] = [];
  const seen = new Set<string>();
  let centralCursor = centralOffset;
  let expectedLocalOffset = 0;
  let payloadBytes = 0;
  let totalBytes = 0;
  for (let index = 0; index < entryCount; index += 1) {
    range(centralCursor, CENTRAL_BYTES, endOffset);
    if (view.getUint32(centralCursor, true) !== CENTRAL_SIGNATURE) fail();
    const versionMadeBy = view.getUint16(centralCursor + 4, true);
    const versionNeeded = view.getUint16(centralCursor + 6, true);
    const flags = view.getUint16(centralCursor + 8, true);
    const compressionMethod = view.getUint16(centralCursor + 10, true);
    const modTime = view.getUint16(centralCursor + 12, true);
    const modDate = view.getUint16(centralCursor + 14, true);
    const crc32 = view.getUint32(centralCursor + 16, true);
    const compressedSize = view.getUint32(centralCursor + 20, true);
    const uncompressedSize = view.getUint32(centralCursor + 24, true);
    const pathLength = view.getUint16(centralCursor + 28, true);
    const extraLength = view.getUint16(centralCursor + 30, true);
    const entryCommentLength = view.getUint16(centralCursor + 32, true);
    const diskStart = view.getUint16(centralCursor + 34, true);
    const internalAttributes = view.getUint16(centralCursor + 36, true);
    const externalAttributes = view.getUint32(centralCursor + 38, true);
    const localOffset = view.getUint32(centralCursor + 42, true);
    const variableLength = pathLength + extraLength + entryCommentLength;
    range(centralCursor + CENTRAL_BYTES, variableLength, endOffset);
    if (
      versionMadeBy !== VERSION_MADE_BY
      || extraLength !== 0
      || entryCommentLength !== 0
      || diskStart !== 0
      || internalAttributes !== 0
      || externalAttributes !== EXTERNAL_ATTRIBUTES
      || localOffset === 0xffffffff
    ) {
      fail();
    }
    metadata({
      versionNeeded,
      flags,
      compressionMethod,
      modTime,
      modDate,
      compressedSize,
      uncompressedSize,
    });
    const pathBytes = bytes.slice(
      centralCursor + CENTRAL_BYTES,
      centralCursor + CENTRAL_BYTES + pathLength,
    );
    if (
      pathBytes.byteLength === 0
      || pathBytes.byteLength > WORKSHOP_DYMOD_LIMITS.pathBytes
    ) {
      fail();
    }
    const decodedPath = path(pathBytes);
    if (
      (index === 0
        ? decodedPath !== 'manifest.json'
        : !ALLOWED_PAYLOAD_PATH.test(decodedPath))
      || seen.has(decodedPath)
      || (
        index > 1
        && compareWorkshopDymodPaths(
          entries[index - 1]!.path,
          decodedPath,
        ) >= 0
      )
    ) {
      fail();
    }
    seen.add(decodedPath);
    const byteLimit = workshopDymodEntryByteLimit(decodedPath);
    if (byteLimit === null || uncompressedSize > byteLimit) fail();
    totalBytes += uncompressedSize;
    if (index > 0) payloadBytes += uncompressedSize;
    if (
      payloadBytes > WORKSHOP_DYMOD_LIMITS.payloadBytes
      || totalBytes > WORKSHOP_DYMOD_LIMITS.totalUncompressedBytes
    ) {
      fail();
    }

    if (localOffset !== expectedLocalOffset) fail();
    range(localOffset, LOCAL_BYTES, centralOffset);
    if (view.getUint32(localOffset, true) !== LOCAL_SIGNATURE) fail();
    const localVersion = view.getUint16(localOffset + 4, true);
    const localFlags = view.getUint16(localOffset + 6, true);
    const localMethod = view.getUint16(localOffset + 8, true);
    const localTime = view.getUint16(localOffset + 10, true);
    const localDate = view.getUint16(localOffset + 12, true);
    const localCrc32 = view.getUint32(localOffset + 14, true);
    const localCompressedSize = view.getUint32(localOffset + 18, true);
    const localUncompressedSize = view.getUint32(localOffset + 22, true);
    const localPathLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    metadata({
      versionNeeded: localVersion,
      flags: localFlags,
      compressionMethod: localMethod,
      modTime: localTime,
      modDate: localDate,
      compressedSize: localCompressedSize,
      uncompressedSize: localUncompressedSize,
    });
    if (
      localCrc32 !== crc32
      || localCompressedSize !== compressedSize
      || localUncompressedSize !== uncompressedSize
      || localPathLength !== pathLength
      || localExtraLength !== 0
    ) {
      fail();
    }
    const localPathOffset = localOffset + LOCAL_BYTES;
    const dataOffset = localPathOffset + localPathLength;
    range(dataOffset, compressedSize, centralOffset);
    if (!equal(bytes.subarray(localPathOffset, dataOffset), pathBytes)) fail();
    expectedLocalOffset = dataOffset + compressedSize;
    entries.push(Object.freeze({
      path: decodedPath,
      pathBytes,
      crc32,
      byteLength: uncompressedSize,
      dataOffset,
    }));
    centralCursor += CENTRAL_BYTES + variableLength;
  }
  if (
    centralCursor !== endOffset
    || expectedLocalOffset !== centralOffset
  ) {
    fail();
  }
  return Object.freeze({ entries: Object.freeze(entries) });
}
