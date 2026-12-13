import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { deepFreeze } from '@daoyuan/schema/deep-freeze';

import { createHash } from 'node:crypto';

import { canonicalJsonEquals, requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import {
  Uint8ArrayReader,
  Uint8ArrayWriter,
  ZipReader,
  type Entry,
} from '@zip.js/zip.js';

import {
  DYMOD_ARCHIVE_BUILD_PROFILE_V2,
} from '@daoyuan/domain/dymod/build-profile';
import type { DymodManifestWire } from '@daoyuan/domain/dymod/manifest-wire';
import { dymodKeyIdSchema } from '@daoyuan/domain/mod-content/manifest';
import {
  dymodManifestCodec,
  migrateVerifiedDymodManifest,
} from '@daoyuan/domain/dymod/manifest-codec';

import {
  DymodArchiveError,
  inspectDymodRawZipProfile,
  isDymodArchiveError,
  type DymodRawZipEntry,
} from '@daoyuan/domain/dymod/archive-profile';
import type { DymodManifestVerifier } from '@daoyuan/domain/dymod/signing';

import {
  assertDymodArchiveClosure,
  parseVerificationContext,
  type DymodArchiveContentFile,
  type DymodArchiveVerificationContextV1,
} from './closure';

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

export type DymodManifestSignatureVerifier = DymodManifestVerifier;

export type ReadDymodArchiveOptions = Readonly<{
  signatureVerifier: DymodManifestSignatureVerifier;
  verificationContext: DymodArchiveVerificationContextV1;
  expectedSigningKeyId?: string;
  expectedArtifactSha256?: string;
  signal?: AbortSignal;
}>;

type VerifiedDymodArchiveFile = DymodArchiveContentFile & Readonly<{
  sha256: string;
}>;

export type VerifiedDymodArchive = Readonly<{
  artifactSha256: string;
  manifest: DymodManifestWire;
  files: readonly VerifiedDymodArchiveFile[];
}>;

/** Takes ownership of freshly extracted bytes; readers only receive copies. */
function immutableVerifiedFile(
  path: string,
  snapshot: Uint8Array,
): VerifiedDymodArchiveFile {
  return Object.freeze({
    path,
    sha256: sha256(snapshot),
    get bytes() {
      return Uint8Array.from(snapshot);
    },
  });
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function assertExpectedArtifactHash(actual: string, expected: string | undefined): void {
  if (expected === undefined) return;
  if (!/^[0-9a-f]{64}$/.test(expected) || actual !== expected) {
    throw new DymodArchiveError(
      'ARTIFACT_HASH_MISMATCH',
      'Dymod artifact does not match the expected SHA-256',
    );
  }
}

function assertZipJsMetadata(entry: Entry, raw: DymodRawZipEntry): void {
  const profile = DYMOD_ARCHIVE_BUILD_PROFILE_V2;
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

function extractStoredEntry(
  entry: Entry,
  raw: DymodRawZipEntry,
  signal: AbortSignal | undefined,
): Effect.Effect<Uint8Array, unknown> {
  return Effect.gen(function* () {
    if (entry.directory) {
      throw new DymodArchiveError('ARCHIVE_METADATA_INVALID', 'Directory entries are forbidden');
    }
    signal?.throwIfAborted();
    const bytes = yield* portStep(() => entry.getData(new Uint8ArrayWriter(Math.max(1, raw.byteLength)), {
      checkSignature: true,
      checkOverlappingEntry: true,
      strictness: 'strict',
      signal,
      useWebWorkers: false,
    })).pipe(Effect.mapError((error) => new DymodArchiveError(
      'FILE_INTEGRITY_INVALID',
      `Stored entry ${raw.path} failed CRC or structural verification`,
      { cause: error },
    )));
    const local = entry.localDirectory;
    if (
      bytes.byteLength !== raw.byteLength
      || local === undefined
      || local.rawExtraField.byteLength !== 0
      || local.version !== DYMOD_ARCHIVE_BUILD_PROFILE_V2.versionNeededToExtract
      || local.compressionMethod !== DYMOD_ARCHIVE_BUILD_PROFILE_V2.compressionMethod
      || local.encrypted
      || local.bitFlag.dataDescriptor
      || !local.bitFlag.languageEncodingFlag
    ) {
      throw new DymodArchiveError(
        'ARCHIVE_METADATA_INVALID',
        `Local metadata is not canonical for ${raw.path}`,
      );
    }
    return bytes;
  });
}

function decodeCanonicalManifest(bytes: Uint8Array, expectedCanonical?: string): DymodManifestWire {
  if (
    bytes.byteLength >= 3
    && bytes[0] === 0xef
    && bytes[1] === 0xbb
    && bytes[2] === 0xbf
  ) {
    throw new DymodArchiveError(
      'MANIFEST_NOT_CANONICAL',
      'manifest.json must not include a UTF-8 byte-order mark',
    );
  }
  let json: string;
  try {
    json = utf8Decoder.decode(bytes);
  } catch (error) {
    throw new DymodArchiveError('MANIFEST_INVALID', 'manifest.json must contain valid UTF-8', {
      cause: error,
    });
  }
  let wireManifest;
  try {
    wireManifest = dymodManifestCodec.decodeWireJson(json);
  } catch (error) {
    throw new DymodArchiveError(
      'MANIFEST_INVALID',
      'manifest.json does not match a supported strict schema',
      { cause: error },
    );
  }
  if (json !== expectedCanonical && requireCanonicalJson(wireManifest) !== json) {
    throw new DymodArchiveError(
      'MANIFEST_NOT_CANONICAL',
      'manifest.json must use RFC 8785 canonical JSON bytes',
    );
  }
  if (expectedCanonical !== undefined && json !== expectedCanonical) {
    throw new DymodArchiveError('MANIFEST_INVALID', 'Readback manifest differs from the signed build');
  }
  return wireManifest;
}

function verifyManifestSignature(
  manifest: DymodManifestWire,
  verifier: DymodManifestSignatureVerifier,
): void {
  try {
    verifier.verify(manifest);
  } catch (error) {
    throw new DymodArchiveError(
      'SIGNATURE_INVALID',
      'manifest.json signature verification failed',
      { cause: error },
    );
  }
}

/**
 * Reads a fixed immutable byte snapshot and returns trusted content only after
 * ZIP metadata, CRC, JCS, Ed25519, byte inventory, and semantic closure pass.
 */
export function readDymodArchive(
  artifact: Uint8Array,
  options: ReadDymodArchiveOptions,
): Promise<VerifiedDymodArchive> {
  return runPromise(Effect.suspend(() => {
    options.signal?.throwIfAborted();
    assertArtifactSize(artifact);
    return verifySnapshot(Uint8Array.from(artifact), options);
  }));
}

/**
 * The same verification without the defensive snapshot, for bytes the caller
 * owns outright and hands over: nothing else may hold or change them until it
 * settles. Use `readDymodArchive` for any other bytes.
 */
export function readOwnedDymodArchive(
  ownedArtifact: Uint8Array,
  options: ReadDymodArchiveOptions,
): Promise<VerifiedDymodArchive> {
  return verifyDymodArchiveSnapshot(ownedArtifact, options);
}

function assertArtifactSize(artifact: Uint8Array): void {
  const { limits } = DYMOD_ARCHIVE_BUILD_PROFILE_V2;
  if (artifact.byteLength === 0) {
    throw new DymodArchiveError('ARTIFACT_EMPTY', 'Dymod artifact cannot be empty');
  }
  if (artifact.byteLength > limits.maxArtifactBytes) {
    throw new DymodArchiveError(
      'ARTIFACT_TOO_LARGE',
      `Dymod artifact exceeds ${limits.maxArtifactBytes} bytes`,
    );
  }
}

export function verifyDymodArchiveSnapshot(
  snapshot: Uint8Array,
  options: ReadDymodArchiveOptions,
  build?: Readonly<{ canonical: string; context: DymodArchiveVerificationContextV1 }>,
): Promise<VerifiedDymodArchive> {
  return runPromise(verifySnapshot(snapshot, options, build));
}

function verifySnapshot(
  snapshot: Uint8Array,
  options: ReadDymodArchiveOptions,
  build?: Readonly<{ canonical: string; context: DymodArchiveVerificationContextV1 }>,
): Effect.Effect<VerifiedDymodArchive, unknown> {
  return Effect.gen(function* () {
    options.signal?.throwIfAborted();
    assertArtifactSize(snapshot);
    const artifactSha256 = sha256(snapshot);
    assertExpectedArtifactHash(artifactSha256, options.expectedArtifactSha256);
    const rawProfile = inspectDymodRawZipProfile(snapshot);

    const zipReader = new ZipReader(new Uint8ArrayReader(snapshot), {
      checkAmbiguity: true,
      checkOverlappingEntry: true,
      checkSignature: true,
      maxAppendedDataSize: 0,
      strictness: 'strict',
      useWebWorkers: false,
    });
    return yield* Effect.gen(function* () {
      const entries: Entry[] = yield* portStep(() => zipReader.getEntries({
        checkAmbiguity: true,
        maxAppendedDataSize: 0,
        strictness: 'strict',
      })).pipe(Effect.mapError((error) => new DymodArchiveError(
        'ARCHIVE_STRUCTURE_INVALID',
        'zip.js rejected the archive structure',
        { cause: error },
      )));
      if (
        zipReader.comment.byteLength !== 0
        || entries.length !== rawProfile.entries.length
      ) {
        throw new DymodArchiveError(
          'ARCHIVE_STRUCTURE_INVALID',
          'Archive directory does not match its canonical raw profile',
        );
      }
      entries.forEach((entry, index) => assertZipJsMetadata(entry, rawProfile.entries[index]));

      const manifestBytes = yield* extractStoredEntry(
        entries[0],
        rawProfile.entries[0],
        options.signal,
      );
      const wireManifest = deepFreeze(decodeCanonicalManifest(manifestBytes, build?.canonical));
      if (
        options.expectedSigningKeyId !== undefined
        && wireManifest.signature.keyId !== dymodKeyIdSchema.parse(options.expectedSigningKeyId)
      ) {
        throw new DymodArchiveError(
          'SIGNATURE_INVALID',
          'manifest.json does not use the expected frozen signing key',
        );
      }
      verifyManifestSignature(wireManifest, options.signatureVerifier);

      const extracted: DymodArchiveContentFile[] = [];
      for (let index = 1; index < entries.length; index += 1) {
        options.signal?.throwIfAborted();
        const raw = rawProfile.entries[index];
        const bytes = yield* extractStoredEntry(entries[index], raw, options.signal);
        extracted.push({ path: raw.path, bytes });
      }
      // Closure is dispatched on the verified historical wire version. Only
      // after those bytes pass do we migrate to the current in-memory model.
      const context = parseVerificationContext(options.verificationContext);
      if (!build || (build.context !== context && !canonicalJsonEquals(build.context, context))) {
        assertDymodArchiveClosure(wireManifest, extracted, context);
      }
      const files = extracted.map(({ path, bytes }) => immutableVerifiedFile(path, bytes));
      if (build) {
        // The pre-sign closure proved the exact inventory whose hashes these signed bytes bind.
        const declared = wireManifest.payload.files;
        if (files.length !== declared.length || files.some((file, i) => file.path !== declared[i].path)) {
          throw new DymodArchiveError('FILE_INVENTORY_INVALID', 'Readback file inventory differs from the signed build');
        }
        if (files.some((file, i) => file.sha256 !== declared[i].sha256 || extracted[i].bytes.byteLength !== declared[i].byteLength)) {
          throw new DymodArchiveError('FILE_INTEGRITY_INVALID', 'Readback file bytes differ from the signed build');
        }
      }
      const verifiedManifest = migrateVerifiedDymodManifest(wireManifest);
      return Object.freeze({
        artifactSha256,
        manifest: deepFreeze(verifiedManifest),
        files: Object.freeze(files),
      });
    }).pipe(
      Effect.catchDefect(Effect.fail),
      Effect.mapError((error) => (isDymodArchiveError(error) ? error : new DymodArchiveError(
        'ARCHIVE_STRUCTURE_INVALID',
        'Dymod archive verification failed',
        { cause: error },
      ))),
      // Releasing a reader whose result or verification failure is already decided.
      Effect.ensuring(portStep(() => zipReader.close()).pipe(Effect.ignore)),
    );
  });
}
