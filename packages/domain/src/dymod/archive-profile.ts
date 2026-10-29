import {
  DYMOD_ARCHIVE_BUILD_PROFILE_V2,
  getDymodEntryByteLimit,
} from '@daoyuan/domain/dymod/build-profile';
import { workshopDymodEntryDocumentPathSchemaAt } from '@daoyuan/domain/dymod/contracts';
import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION } from '@daoyuan/domain/entry-content';

type DymodArchiveErrorCode =
  | 'ARTIFACT_EMPTY'
  | 'ARTIFACT_HASH_MISMATCH'
  | 'ARTIFACT_TOO_LARGE'
  | 'ARCHIVE_STRUCTURE_INVALID'
  | 'ARCHIVE_ENTRY_LIMIT_EXCEEDED'
  | 'ARCHIVE_METADATA_INVALID'
  | 'ARCHIVE_PATH_INVALID'
  | 'MANIFEST_INVALID'
  | 'MANIFEST_NOT_CANONICAL'
  | 'SIGNATURE_INVALID'
  | 'FILE_INVENTORY_INVALID'
  | 'FILE_INTEGRITY_INVALID'
  | 'FILE_CONTENT_INVALID'
  | 'SEMANTIC_CLOSURE_INVALID'
  | 'RESOURCE_CLOSURE_INVALID'
  | 'DEPENDENCY_CLOSURE_INVALID';

export class DymodArchiveError extends Error {
  constructor(
    readonly code: DymodArchiveErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'DymodArchiveError';
  }
}

export function isDymodArchiveError(error: unknown): error is DymodArchiveError {
  return error instanceof DymodArchiveError;
}

const END_OF_CENTRAL_DIRECTORY_SIGNATURE = 0x06054b50;
const CENTRAL_FILE_HEADER_SIGNATURE = 0x02014b50;
const LOCAL_FILE_HEADER_SIGNATURE = 0x04034b50;
const END_OF_CENTRAL_DIRECTORY_BYTES = 22;
const CENTRAL_FILE_HEADER_BYTES = 46;
const LOCAL_FILE_HEADER_BYTES = 30;
const UTF8_FLAG = 0x0800;
const DOS_EPOCH_TIME = 0;
const DOS_EPOCH_DATE = 0x0021;

const manifestPath = 'manifest.json';
const entryDocumentPath = workshopDymodEntryDocumentPathSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION);
const otherPayloadPath = /^(?:README\.md|assets\/[a-z][a-z0-9_-]*\.css)$/u;

/** An entry document path of any current kind, `<archive directory>/<entry ID>.json`. */
export function isDymodArchiveEntryDocumentPath(path: string): boolean {
  return entryDocumentPath.safeParse(path).success;
}

/**
 * The single archive payload path rule. Entry documents of kinds introduced
 * after entry-content 1 (`scripts/`) exist only in Manifest v3; the v1/v2
 * manifest schemas reject them before any inventory check, and readers without
 * this rule reject the archive outright.
 */
export function isDymodArchivePayloadPath(path: string): boolean {
  return isDymodArchiveEntryDocumentPath(path) || otherPayloadPath.test(path);
}

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });
const utf8Encoder = new TextEncoder();

export type DymodRawZipEntry = Readonly<{
  path: string;
  pathBytes: Uint8Array;
  crc32: number;
  byteLength: number;
  localHeaderOffset: number;
  dataOffset: number;
}>;

type DymodRawZipProfile = Readonly<{
  entries: readonly DymodRawZipEntry[];
  centralDirectoryOffset: number;
}>;

function structureError(message: string, options?: ErrorOptions): DymodArchiveError {
  return new DymodArchiveError('ARCHIVE_STRUCTURE_INVALID', message, options);
}

function metadataError(message: string): DymodArchiveError {
  return new DymodArchiveError('ARCHIVE_METADATA_INVALID', message);
}

function pathError(message: string, options?: ErrorOptions): DymodArchiveError {
  return new DymodArchiveError('ARCHIVE_PATH_INVALID', message, options);
}

function ensureRange(
  offset: number,
  length: number,
  upperBound: number,
  label: string,
): void {
  if (
    !Number.isSafeInteger(offset)
    || !Number.isSafeInteger(length)
    || offset < 0
    || length < 0
    || offset > upperBound
    || length > upperBound - offset
  ) {
    throw structureError(`${label} points outside the archive`);
  }
}

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.byteLength === right.byteLength
    && left.every((value, index) => value === right[index]);
}

export function compareDymodUtf8Paths(left: string, right: string): number {
  const leftBytes = utf8Encoder.encode(left);
  const rightBytes = utf8Encoder.encode(right);
  const sharedLength = Math.min(leftBytes.byteLength, rightBytes.byteLength);
  for (let index = 0; index < sharedLength; index += 1) {
    const difference = leftBytes[index] - rightBytes[index];
    if (difference !== 0) return difference;
  }
  return leftBytes.byteLength - rightBytes.byteLength;
}

function decodeCanonicalPath(rawPath: Uint8Array): string {
  let path: string;
  try {
    path = utf8Decoder.decode(rawPath);
  } catch (error) {
    throw pathError('Archive entry names must be valid UTF-8', { cause: error });
  }
  if (!equalBytes(utf8Encoder.encode(path), rawPath)) {
    throw pathError('Archive entry names must use canonical UTF-8 bytes');
  }
  if (
    path.normalize('NFC') !== path
    || path.startsWith('/')
    || path.includes('\\')
    || path.includes('\0')
    || /[\u0000-\u001f\u007f]/.test(path)
  ) {
    throw pathError('Archive entry path is not a canonical POSIX relative path');
  }
  const segments = path.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    throw pathError('Archive entry path contains an unsafe segment');
  }
  return path;
}

function assertCanonicalMetadata(fields: Readonly<{
  versionNeeded: number;
  flags: number;
  compressionMethod: number;
  modTime: number;
  modDate: number;
  compressedSize: number;
  uncompressedSize: number;
}>): void {
  const profile = DYMOD_ARCHIVE_BUILD_PROFILE_V2;
  if (
    fields.versionNeeded !== profile.versionNeededToExtract
    || fields.flags !== UTF8_FLAG
    || fields.compressionMethod !== profile.compressionMethod
    || fields.modTime !== DOS_EPOCH_TIME
    || fields.modDate !== DOS_EPOCH_DATE
    || fields.compressedSize !== fields.uncompressedSize
  ) {
    throw metadataError('Archive entry does not match the deterministic ZIP profile');
  }
}

/**
 * Parses only the small ZIP structure needed to prove the canonical V1 profile.
 * zip.js remains the content reader and CRC authority; this preflight closes
 * metadata gaps that its public API intentionally accepts (ZIP64 and extras).
 */
export function inspectDymodRawZipProfile(bytes: Uint8Array): DymodRawZipProfile {
  const { limits } = DYMOD_ARCHIVE_BUILD_PROFILE_V2;
  if (bytes.byteLength === 0) {
    throw new DymodArchiveError('ARTIFACT_EMPTY', 'Dymod artifact cannot be empty');
  }
  if (bytes.byteLength > limits.maxArtifactBytes) {
    throw new DymodArchiveError(
      'ARTIFACT_TOO_LARGE',
      `Dymod artifact exceeds ${limits.maxArtifactBytes} bytes`,
    );
  }
  if (bytes.byteLength < END_OF_CENTRAL_DIRECTORY_BYTES) {
    throw structureError('Archive is too short to contain an end record');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const endOffset = bytes.byteLength - END_OF_CENTRAL_DIRECTORY_BYTES;
  if (view.getUint32(endOffset, true) !== END_OF_CENTRAL_DIRECTORY_SIGNATURE) {
    throw structureError('Archive end record must be the final structure');
  }

  const diskNumber = view.getUint16(endOffset + 4, true);
  const centralDirectoryDisk = view.getUint16(endOffset + 6, true);
  const entriesOnDisk = view.getUint16(endOffset + 8, true);
  const entryCount = view.getUint16(endOffset + 10, true);
  const centralDirectorySize = view.getUint32(endOffset + 12, true);
  const centralDirectoryOffset = view.getUint32(endOffset + 16, true);
  const commentLength = view.getUint16(endOffset + 20, true);
  if (
    diskNumber !== 0
    || centralDirectoryDisk !== 0
    || entriesOnDisk !== entryCount
    || commentLength !== 0
    || entryCount === 0xffff
    || centralDirectorySize === 0xffffffff
    || centralDirectoryOffset === 0xffffffff
  ) {
    throw metadataError('Split, commented, or ZIP64 archives are forbidden');
  }
  if (entryCount === 0) {
    throw structureError('Archive must contain manifest.json');
  }
  if (entryCount > limits.maxArchiveEntries) {
    throw new DymodArchiveError(
      'ARCHIVE_ENTRY_LIMIT_EXCEEDED',
      `Archive exceeds ${limits.maxArchiveEntries} entries`,
    );
  }
  if (centralDirectoryOffset + centralDirectorySize !== endOffset) {
    throw structureError('Central directory must be contiguous with the archive end record');
  }

  const entries: DymodRawZipEntry[] = [];
  let centralCursor = centralDirectoryOffset;
  let expectedLocalOffset = 0;
  let payloadBytes = 0;
  let totalBytes = 0;
  const seenPaths = new Set<string>();

  for (let index = 0; index < entryCount; index += 1) {
    ensureRange(centralCursor, CENTRAL_FILE_HEADER_BYTES, endOffset, 'Central directory entry');
    if (view.getUint32(centralCursor, true) !== CENTRAL_FILE_HEADER_SIGNATURE) {
      throw structureError('Central directory contains an invalid entry header');
    }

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
    const diskNumberStart = view.getUint16(centralCursor + 34, true);
    const internalFileAttributes = view.getUint16(centralCursor + 36, true);
    const externalFileAttributes = view.getUint32(centralCursor + 38, true);
    const localHeaderOffset = view.getUint32(centralCursor + 42, true);
    const variableLength = pathLength + extraLength + entryCommentLength;
    ensureRange(
      centralCursor + CENTRAL_FILE_HEADER_BYTES,
      variableLength,
      endOffset,
      'Central directory metadata',
    );
    if (
      versionMadeBy !== DYMOD_ARCHIVE_BUILD_PROFILE_V2.versionMadeBy
      || extraLength !== 0
      || entryCommentLength !== 0
      || diskNumberStart !== 0
      || internalFileAttributes !== DYMOD_ARCHIVE_BUILD_PROFILE_V2.internalFileAttributes
      || externalFileAttributes !== DYMOD_ARCHIVE_BUILD_PROFILE_V2.externalFileAttributes
      || localHeaderOffset === 0xffffffff
    ) {
      throw metadataError('Archive entry metadata is not canonical');
    }
    assertCanonicalMetadata({
      versionNeeded,
      flags,
      compressionMethod,
      modTime,
      modDate,
      compressedSize,
      uncompressedSize,
    });

    const pathBytes = bytes.slice(
      centralCursor + CENTRAL_FILE_HEADER_BYTES,
      centralCursor + CENTRAL_FILE_HEADER_BYTES + pathLength,
    );
    if (pathBytes.byteLength === 0 || pathBytes.byteLength > limits.maxEntryPathBytes) {
      throw pathError(`Archive entry path must be 1-${limits.maxEntryPathBytes} UTF-8 bytes`);
    }
    const path = decodeCanonicalPath(pathBytes);
    const allowed = index === 0 ? path === manifestPath : isDymodArchivePayloadPath(path);
    if (!allowed || (index > 0 && path === manifestPath)) {
      throw pathError(`Unsupported archive path: ${path}`);
    }
    if (seenPaths.has(path)) {
      throw pathError(`Duplicate archive path: ${path}`);
    }
    seenPaths.add(path);
    if (index > 1 && compareDymodUtf8Paths(entries[index - 1].path, path) >= 0) {
      throw pathError('Payload entries must use strict UTF-8 lexicographic order');
    }

    const entryLimit = getDymodEntryByteLimit(path);
    if (entryLimit === undefined || uncompressedSize > entryLimit) {
      throw new DymodArchiveError(
        'ARCHIVE_ENTRY_LIMIT_EXCEEDED',
        `Archive entry ${path} exceeds its byte limit`,
      );
    }
    totalBytes += uncompressedSize;
    if (index > 0) payloadBytes += uncompressedSize;
    if (
      payloadBytes > limits.maxPayloadFileBytes
      || totalBytes > limits.maxTotalUncompressedBytes
    ) {
      throw new DymodArchiveError(
        'ARCHIVE_ENTRY_LIMIT_EXCEEDED',
        'Archive uncompressed content exceeds the aggregate byte limit',
      );
    }

    if (localHeaderOffset !== expectedLocalOffset) {
      throw structureError('Local entries must be contiguous and match central-directory order');
    }
    ensureRange(localHeaderOffset, LOCAL_FILE_HEADER_BYTES, centralDirectoryOffset, 'Local entry');
    if (view.getUint32(localHeaderOffset, true) !== LOCAL_FILE_HEADER_SIGNATURE) {
      throw structureError('Archive contains an invalid local entry header');
    }
    const localVersionNeeded = view.getUint16(localHeaderOffset + 4, true);
    const localFlags = view.getUint16(localHeaderOffset + 6, true);
    const localCompressionMethod = view.getUint16(localHeaderOffset + 8, true);
    const localModTime = view.getUint16(localHeaderOffset + 10, true);
    const localModDate = view.getUint16(localHeaderOffset + 12, true);
    const localCrc32 = view.getUint32(localHeaderOffset + 14, true);
    const localCompressedSize = view.getUint32(localHeaderOffset + 18, true);
    const localUncompressedSize = view.getUint32(localHeaderOffset + 22, true);
    const localPathLength = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLength = view.getUint16(localHeaderOffset + 28, true);
    assertCanonicalMetadata({
      versionNeeded: localVersionNeeded,
      flags: localFlags,
      compressionMethod: localCompressionMethod,
      modTime: localModTime,
      modDate: localModDate,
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
      throw metadataError('Local and central entry metadata must match exactly');
    }
    const localPathOffset = localHeaderOffset + LOCAL_FILE_HEADER_BYTES;
    const dataOffset = localPathOffset + localPathLength;
    ensureRange(dataOffset, compressedSize, centralDirectoryOffset, 'Stored entry data');
    if (!equalBytes(bytes.subarray(localPathOffset, dataOffset), pathBytes)) {
      throw metadataError('Local and central entry paths must match exactly');
    }
    expectedLocalOffset = dataOffset + compressedSize;

    entries.push(Object.freeze({
      path,
      pathBytes,
      crc32,
      byteLength: uncompressedSize,
      localHeaderOffset,
      dataOffset,
    }));
    centralCursor += CENTRAL_FILE_HEADER_BYTES + variableLength;
  }

  if (centralCursor !== endOffset || expectedLocalOffset !== centralDirectoryOffset) {
    throw structureError('Archive contains unaccounted bytes between ZIP structures');
  }

  return Object.freeze({
    entries: Object.freeze(entries),
    centralDirectoryOffset,
  });
}
