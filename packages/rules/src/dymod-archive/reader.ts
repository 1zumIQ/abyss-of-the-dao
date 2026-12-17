import 'server-only';

import * as Effect from 'effect/Effect';

import { runPromise } from '@daoyuan/effect-kit/run';

import { deepFreeze } from '@daoyuan/schema/deep-freeze';

import { canonicalJsonEquals, requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import type { DymodManifestWire } from '@daoyuan/domain/dymod/manifest-wire';
import { dymodKeyIdSchema } from '@daoyuan/domain/mod-content/manifest';
import {
  dymodManifestCodec,
  migrateVerifiedDymodManifest,
} from '@daoyuan/domain/dymod/manifest-codec';

import {
  assertDymodArtifactSize,
  DymodArchiveError,
  isDymodArchiveError,
} from '@daoyuan/domain/dymod/archive-profile';
import type { DymodManifestVerifier } from '@daoyuan/domain/dymod/signing';

import {
  assertDymodArchiveClosure,
  assertFileInventory,
  parseVerificationContext,
  sha256,
  type DymodArchiveVerificationContextV1,
} from './closure';
import { readDymodZip, type DymodArchiveContentFile } from './zip/read';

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
  verifiedSha256: string,
): VerifiedDymodArchiveFile {
  return Object.freeze({
    path,
    sha256: verifiedSha256,
    get bytes() {
      return Uint8Array.from(snapshot);
    },
  });
}

function assertExpectedArtifactHash(actual: string, expected: string | undefined): void {
  if (expected === undefined) return;
  if (actual !== expected) {
    throw new DymodArchiveError(
      'ARTIFACT_HASH_MISMATCH',
      'Dymod artifact does not match the expected SHA-256',
    );
  }
}

type SignedBuild = Readonly<{
  canonical: string;
  manifest: DymodManifestWire;
  context: DymodArchiveVerificationContextV1;
}>;

function decodeCanonicalManifest(bytes: Uint8Array, build?: SignedBuild): DymodManifestWire {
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
  if (build) {
    if (json !== build.canonical) {
      throw new DymodArchiveError('MANIFEST_INVALID', 'Readback manifest differs from the signed build');
    }
    return build.manifest;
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
  if (requireCanonicalJson(wireManifest) !== json) {
    throw new DymodArchiveError(
      'MANIFEST_NOT_CANONICAL',
      'manifest.json must use RFC 8785 canonical JSON bytes',
    );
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
  return verifyDymodArchiveSnapshot(artifact, options, 'copy');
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
  return verifyDymodArchiveSnapshot(ownedArtifact, options, 'owned');
}

export function verifyDymodArchiveSnapshot(
  artifact: Uint8Array,
  options: ReadDymodArchiveOptions,
  ownership: 'copy' | 'owned',
  build?: SignedBuild,
): Promise<VerifiedDymodArchive> {
  return runPromise(Effect.gen(function* () {
    options.signal?.throwIfAborted();
    // Reject oversize inputs before allocating a private copy or hashing the bytes.
    assertDymodArtifactSize(artifact);
    const snapshot = ownership === 'owned' ? artifact : Uint8Array.from(artifact);
    const artifactSha256 = sha256(snapshot);
    assertExpectedArtifactHash(artifactSha256, options.expectedArtifactSha256);
    const { manifest: wireManifest, files: extracted } = yield* readDymodZip(snapshot, (bytes) => {
      const manifest = deepFreeze(decodeCanonicalManifest(bytes, build));
      if (
        options.expectedSigningKeyId !== undefined
        && manifest.signature.keyId !== dymodKeyIdSchema.parse(options.expectedSigningKeyId)
      ) {
        throw new DymodArchiveError(
          'SIGNATURE_INVALID',
          'manifest.json does not use the expected frozen signing key',
        );
      }
      verifyManifestSignature(manifest, options.signatureVerifier);
      return manifest;
    }, options.signal);
    // Closure is dispatched on the verified historical wire version. Only
    // after those bytes pass do we migrate to the current in-memory model.
    assertFileInventory(wireManifest, extracted);
    const context = parseVerificationContext(options.verificationContext);
    if (!build || (build.context !== context && !canonicalJsonEquals(build.context, context))) {
      assertDymodArchiveClosure(wireManifest, extracted, context);
    }
    // Public files can outlive ownership of the input archive.
    const files = extracted.map(({ path, bytes }, i) => (
      immutableVerifiedFile(path, Uint8Array.from(bytes), wireManifest.payload.files[i].sha256)
    ));
    return Object.freeze({
      artifactSha256,
      manifest: deepFreeze(migrateVerifiedDymodManifest(wireManifest)),
      files: Object.freeze(files),
    });
  }).pipe(
    Effect.catchDefect(Effect.fail),
    Effect.mapError((error) => (options.signal?.aborted || isDymodArchiveError(error) ? error : new DymodArchiveError(
      'ARCHIVE_STRUCTURE_INVALID',
      'Dymod archive verification failed',
      { cause: error },
    ))),
  ));
}
