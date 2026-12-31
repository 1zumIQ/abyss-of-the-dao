import { Uint8ArrayReader, ZipReader, type Entry, type FileEntry } from '@zip.js/zip.js';
import * as Effect from 'effect/Effect';

import { declareFailures, portStep } from '@daoyuan/effect-kit/ports';
import { DYMOD_ARCHIVE_BUILD_PROFILE_V2 } from '@daoyuan/domain/dymod/build-profile';
import {
  DymodArchiveError,
  inspectDymodRawZipProfile,
  isDymodArchiveError,
  type DymodRawZipEntry,
} from '@daoyuan/domain/dymod/archive-profile';

export type DymodArchiveContentFile = Readonly<{ path: string; bytes: Uint8Array }>;

/** A synchronous archive check as one step. It throws its refusal; anything else it throws is a bug. */
export function archiveCheck<A>(check: () => A): Effect.Effect<A, DymodArchiveError> {
  return declareFailures(
    Effect.try({ try: check, catch: (raised) => raised }),
    (raised) => (isDymodArchiveError(raised) ? raised : undefined),
  );
}

function assertFileEntries(entries: Entry[], directory: readonly DymodRawZipEntry[]): asserts entries is FileEntry[] {
  const profile = DYMOD_ARCHIVE_BUILD_PROFILE_V2;
  for (const [index, entry] of entries.entries()) {
    const raw = directory[index];
    if (
      entry.directory
      || entry.filename !== raw.path
      || entry.rawFilename.byteLength !== raw.pathBytes.byteLength
      || !entry.rawFilename.every((value, index) => value === raw.pathBytes[index])
      || !entry.filenameUTF8
      || entry.encrypted
      || entry.compressionMethod !== profile.compressionMethod
      || entry.compressedSize !== raw.byteLength
      || entry.uncompressedSize !== raw.byteLength
      || entry.signature !== raw.crc32
      || entry.version !== profile.versionNeededToExtract
      || entry.versionMadeBy !== profile.versionMadeBy
      || entry.externalFileAttributes !== profile.externalFileAttributes
      || entry.internalFileAttributes !== profile.internalFileAttributes
      || entry.diskNumberStart !== 0
      || entry.rawExtraField.byteLength !== 0
      || entry.rawComment.byteLength !== 0
      || entry.comment !== ''
      || entry.zip64 === true
    ) {
      throw new DymodArchiveError(
        'ARCHIVE_METADATA_INVALID',
        `zip.js metadata disagrees with the canonical profile for ${raw.path}`,
      );
    }
  }
}

function extractStoredEntry(
  snapshot: Uint8Array,
  entry: FileEntry,
  raw: DymodRawZipEntry,
): Effect.Effect<Uint8Array, DymodArchiveError> {
  return Effect.gen(function* () {
    // STORE is the only accepted method. Let zip.js check CRC, length
    // and local metadata, then use the bounded range in the pinned input.
    let length = 0;
    yield* portStep((signal) => entry.getData(new WritableStream<Uint8Array>({
      write(chunk) { length += chunk.byteLength; },
    }), { signal }), (error) => new DymodArchiveError(
      'FILE_INTEGRITY_INVALID',
      `Stored entry ${raw.path} failed CRC or structural verification`,
      { cause: error },
    ));
    const local = entry.localDirectory;
    if (
      length !== raw.byteLength
      || local === undefined
      || local.rawExtraField.byteLength !== 0
      || local.version !== DYMOD_ARCHIVE_BUILD_PROFILE_V2.versionNeededToExtract
      || local.compressionMethod !== DYMOD_ARCHIVE_BUILD_PROFILE_V2.compressionMethod
      || local.encrypted
      || local.bitFlag.dataDescriptor
      || !local.bitFlag.languageEncodingFlag
    ) {
      return yield* Effect.fail(new DymodArchiveError(
        'ARCHIVE_METADATA_INVALID',
        `Local metadata is not canonical for ${raw.path}`,
      ));
    }
    return snapshot.subarray(raw.dataOffset, raw.dataOffset + raw.byteLength);
  });
}

/** Read the manifest first. File views borrow the caller's fixed snapshot until verification ends. */
export function readDymodZip<Manifest, E>(
  snapshot: Uint8Array,
  decodeManifest: (bytes: Uint8Array) => Effect.Effect<Manifest, E>,
): Effect.Effect<Readonly<{ manifest: Manifest; files: readonly DymodArchiveContentFile[] }>, DymodArchiveError | E> {
  return Effect.flatMap(archiveCheck(() => inspectDymodRawZipProfile(snapshot)), (rawProfile) => {
    const zipReader = new ZipReader(new Uint8ArrayReader(snapshot), {
      checkAmbiguity: true,
      checkOverlappingEntry: true,
      checkSignature: true,
      maxAppendedDataSize: 0,
      strictness: 'strict',
      useWebWorkers: false,
    });
    return Effect.gen(function* () {
      const entries = yield* portStep(() => zipReader.getEntries(), (error) => new DymodArchiveError(
        'ARCHIVE_STRUCTURE_INVALID',
        'zip.js rejected the archive structure',
        { cause: error },
      ));
      if (
        zipReader.comment.byteLength !== 0
        || entries.length !== rawProfile.entries.length
      ) {
        return yield* Effect.fail(new DymodArchiveError(
          'ARCHIVE_STRUCTURE_INVALID',
          'Archive directory does not match its canonical raw profile',
        ));
      }
      const fileEntries = yield* archiveCheck(() => {
        assertFileEntries(entries, rawProfile.entries);
        return entries;
      });

      const manifest = yield* decodeManifest(yield* extractStoredEntry(snapshot, fileEntries[0], rawProfile.entries[0]));
      const files: DymodArchiveContentFile[] = [];
      for (let index = 1; index < fileEntries.length; index += 1) {
        const raw = rawProfile.entries[index];
        const bytes = yield* extractStoredEntry(snapshot, fileEntries[index], raw);
        files.push({ path: raw.path, bytes });
      }
      return { manifest, files };
    }).pipe(
      // A close failure cannot change the result of verification.
      Effect.ensuring(portStep(() => zipReader.close()).pipe(Effect.ignore)),
    );
  });
}
