import 'server-only';

import { deepFreeze } from '@daoyuan/schema/deep-freeze';

import { createHash } from 'node:crypto';

import { canonicalJsonEquals, requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import { writeDymodArchiveContainer } from '@daoyuan/domain/dymod/archive';
import { compareDymodUtf8Paths, DymodArchiveError } from '@daoyuan/domain/dymod/archive-profile';
import {
  DYMOD_ARCHIVE_BUILD_PROFILE_V2,
  getDymodEntryByteLimit,
} from '@daoyuan/domain/dymod/build-profile';
import {
  dymodManifestPayloadSchemaV1,
  dymodManifestPayloadSchemaV2,
  dymodManifestPayloadSchemaV3,
  dymodManifestPayloadSchemaV4,
  dymodManifestPayloadSourceSchemaV1,
  dymodManifestPayloadSourceSchemaV2,
  dymodManifestPayloadSourceSchemaV3,
  dymodManifestPayloadSourceSchemaV4,
  type DymodManifestWire,
  type DymodManifestPayloadSourceV1,
  type DymodManifestPayloadSourceV2,
  type DymodManifestPayloadSourceV3,
  type DymodManifestPayloadSourceV4,
} from '@daoyuan/domain/dymod/manifest-wire';
import { dymodKeyIdSchema, type DymodManifestV4 } from '@daoyuan/domain/mod-content/manifest';
import {
  dymodManifestCodec,
} from '@daoyuan/domain/dymod/manifest-codec';
import type { DymodManifestSigner } from '@daoyuan/domain/dymod/signing';
import type {
  ManifestPayloadV1,
  ManifestPayloadV2,
  ManifestPayloadV3,
} from '@daoyuan/domain/mod-content/manifest';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import {
  assertDymodArchiveClosure,
  type DymodArchiveContentFile,
  type DymodArchiveVerificationContextV1,
} from './closure';
import {
  verifyDymodArchiveSnapshot,
  type DymodManifestSignatureVerifier,
  type VerifiedDymodArchive,
} from './reader';

const utf8Encoder = new TextEncoder();

export type BuildDymodArchiveInput = Readonly<{
  // Manifest v4 keeps the v3 payload shape.
  manifestVersion?: 1 | 2 | 3 | 4;
  manifestPayloadSource: DymodManifestPayloadSourceV1 | DymodManifestPayloadSourceV2 | DymodManifestPayloadSourceV3;
  files: readonly DymodArchiveContentFile[];
}>;

const manifestPayloadSchemas = Object.freeze({
  1: { source: dymodManifestPayloadSourceSchemaV1, payload: dymodManifestPayloadSchemaV1 },
  2: { source: dymodManifestPayloadSourceSchemaV2, payload: dymodManifestPayloadSchemaV2 },
  3: { source: dymodManifestPayloadSourceSchemaV3, payload: dymodManifestPayloadSchemaV3 },
  4: { source: dymodManifestPayloadSourceSchemaV4, payload: dymodManifestPayloadSchemaV4 },
});

export type BuildDymodArchiveOptions = Readonly<{
  expectedSigningKeyId: string;
  manifestSigner: DymodManifestSigner;
  signatureVerifier: DymodManifestSignatureVerifier;
  verificationContext: DymodArchiveVerificationContextV1;
  signal?: AbortSignal;
  /** The caller hands over the file bytes, so the build need not snapshot them. */
  filesOwned?: boolean;
}>;

export type BuiltDymodArchive = VerifiedDymodArchive & Readonly<{
  /** A private copy on every read. */
  artifactBytes: Uint8Array;
  /** The archive's own bytes without a copy, which callers must not change. */
  sharedArtifactBytes: Uint8Array;
}>;

function snapshotFiles(
  files: readonly DymodArchiveContentFile[],
  filesOwned = false,
): readonly DymodArchiveContentFile[] {
  const { limits } = DYMOD_ARCHIVE_BUILD_PROFILE_V2;
  if (files.length + 1 > limits.maxArchiveEntries) {
    throw new DymodArchiveError(
      'ARCHIVE_ENTRY_LIMIT_EXCEEDED',
      `Archive exceeds ${limits.maxArchiveEntries} entries`,
    );
  }
  let payloadBytes = 0;
  const seenPaths = new Set<string>();
  // The content compiler owns these typed records. Snapshot the bytes across
  // async signing, while keeping archive identity and size checks here.
  for (const { path, bytes } of files) {
    if (seenPaths.has(path)) {
      throw new DymodArchiveError(
        'FILE_INVENTORY_INVALID',
        'Build files must have unique paths',
      );
    }
    const pathByteLength = utf8Encoder.encode(path).byteLength;
    if (pathByteLength === 0 || pathByteLength > limits.maxEntryPathBytes) {
      throw new DymodArchiveError(
        'ARCHIVE_PATH_INVALID',
        `Archive path must be 1-${limits.maxEntryPathBytes} UTF-8 bytes`,
      );
    }
    seenPaths.add(path);
    const entryLimit = getDymodEntryByteLimit(path);
    if (entryLimit === undefined || bytes.byteLength > entryLimit) {
      throw new DymodArchiveError(
        'ARCHIVE_ENTRY_LIMIT_EXCEEDED',
        `${path} exceeds its byte limit`,
      );
    }
    payloadBytes += bytes.byteLength;
    if (payloadBytes > limits.maxPayloadFileBytes) {
      throw new DymodArchiveError(
        'ARCHIVE_ENTRY_LIMIT_EXCEEDED',
        'Payload files exceed the aggregate byte limit',
      );
    }
  }
  const snapshots = files.map(({ path, bytes }) => Object.freeze({
    path,
    bytes: filesOwned ? bytes : Uint8Array.from(bytes),
  }));
  snapshots.sort((left, right) => compareDymodUtf8Paths(left.path, right.path));
  return Object.freeze(snapshots);
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function encodeAndAssertArchiveSize(
  manifest: DymodManifestWire,
  files: readonly DymodArchiveContentFile[],
) {
  const canonical = requireCanonicalJson(manifest);
  const manifestBytes = utf8Encoder.encode(canonical);
  const { limits } = DYMOD_ARCHIVE_BUILD_PROFILE_V2;
  const payloadBytes = files.reduce((sum, file) => sum + file.bytes.byteLength, 0);
  if (
    manifestBytes.byteLength > limits.maxManifestBytes
    || manifestBytes.byteLength + payloadBytes > limits.maxTotalUncompressedBytes
  ) {
    throw new DymodArchiveError(
      'ARCHIVE_ENTRY_LIMIT_EXCEEDED',
      'Manifest or total archive content exceeds the build profile',
    );
  }
  return { canonical, manifestBytes };
}

const assembleSignedDymodArchive = Effect.fn('rules.assemble-signed-dymod-archive')(function* (
  manifest: DymodManifestWire,
  files: readonly DymodArchiveContentFile[],
  options: Omit<BuildDymodArchiveOptions, 'manifestSigner'>,
  verifiedContext: DymodArchiveVerificationContextV1,
): Effect.fn.Return<BuiltDymodArchive, unknown> {
  const { canonical, manifestBytes } = encodeAndAssertArchiveSize(manifest, files);

  const filesByPath = new Map(files.map((file) => [file.path, file]));
  const orderedFiles: DymodArchiveContentFile[] = [{
    path: 'manifest.json',
    bytes: manifestBytes,
  }];
  for (const declared of manifest.payload.files) {
    const file = filesByPath.get(declared.path);
    if (file === undefined) {
      throw new DymodArchiveError(
        'FILE_INVENTORY_INVALID',
        `Missing build input for ${declared.path}`,
      );
    }
    orderedFiles.push(file);
  }

  // The writer's fresh buffer never leaves this function; callers get copies.
  const artifactBytes = yield* portStep(() => writeDymodArchiveContainer(orderedFiles, options.signal));
  const verified = yield* portStep(() => verifyDymodArchiveSnapshot(artifactBytes, {
    expectedSigningKeyId: options.expectedSigningKeyId,
    signatureVerifier: options.signatureVerifier,
    verificationContext: options.verificationContext,
    signal: options.signal,
  }, { canonical, context: verifiedContext }));
  return Object.freeze({
    ...verified,
    manifest: verified.manifest,
    get artifactBytes() {
      return Uint8Array.from(artifactBytes);
    },
    sharedArtifactBytes: artifactBytes,
  });
});

/**
 * Builds the complete signed artifact without leaving hashing, manifest
 * assembly, signing order, or readback verification to Workflow callers.
 */
export function buildDymodArchive(
  input: Readonly<{ manifestVersion?: 4; manifestPayloadSource: DymodManifestPayloadSourceV4; files: readonly DymodArchiveContentFile[] }>,
  options: BuildDymodArchiveOptions,
): Promise<Omit<BuiltDymodArchive, 'manifest'> & Readonly<{ manifest: DymodManifestV4 }>>;
export function buildDymodArchive(input: BuildDymodArchiveInput, options: BuildDymodArchiveOptions): Promise<BuiltDymodArchive>;
export function buildDymodArchive(
  input: BuildDymodArchiveInput,
  options: BuildDymodArchiveOptions,
): Promise<BuiltDymodArchive> {
  return runPromise(Effect.gen(function* () {
    options.signal?.throwIfAborted();
    // Limits are checked before any untrusted file bytes are duplicated.
    const files = snapshotFiles(input.files, options.filesOwned);
    const manifestVersion = input.manifestVersion ?? 4;
    const schemas = manifestPayloadSchemas[manifestVersion];
    let payloadSourceSnapshot: DymodManifestPayloadSourceV1 | DymodManifestPayloadSourceV2 | DymodManifestPayloadSourceV3;
    try {
      payloadSourceSnapshot = schemas.source.parse(input.manifestPayloadSource);
    } catch (error) {
      throw new DymodArchiveError(
        'MANIFEST_INVALID',
        'Manifest payload source must be a strict JSON value',
        { cause: error },
      );
    }
    const rawPayload = {
      ...payloadSourceSnapshot,
      files: files.map(({ path, bytes }) => ({
        path,
        sha256: sha256(bytes),
        byteLength: bytes.byteLength,
      })),
    };
    let parsedPayload: ManifestPayloadV1 | ManifestPayloadV2 | ManifestPayloadV3;
    try {
      parsedPayload = schemas.payload.parse(rawPayload);
    } catch (error) {
      throw new DymodArchiveError(
        'MANIFEST_INVALID',
        'Manifest payload source does not match the selected historical schema',
        { cause: error },
      );
    }
    const payload = deepFreeze(structuredClone(parsedPayload));
    const expectedSigningKeyId = dymodKeyIdSchema.parse(options.expectedSigningKeyId);
    if (options.manifestSigner.keyId !== expectedSigningKeyId) {
      throw new DymodArchiveError(
        'SIGNATURE_INVALID',
        'Manifest signer does not match the frozen expected signing key',
      );
    }
    const provisionalManifest = deepFreeze(dymodManifestCodec.decodeWire({
      schemaVersion: manifestVersion,
      payload,
      signature: {
        algorithm: 'Ed25519',
        keyId: expectedSigningKeyId,
        value: 'A'.repeat(86),
      },
    }));
    encodeAndAssertArchiveSize(provisionalManifest, files);
    // Every content, resource, and dependency invariant must pass before the
    // platform private key is allowed to sign any bytes.
    const verifiedContext = assertDymodArchiveClosure(provisionalManifest, files, options.verificationContext);
    const { signature: provisionalSignature, ...signingInput } = provisionalManifest;
    const signedManifest = dymodManifestCodec.decodeWire((yield* portStep(() => Promise.resolve(
      options.manifestSigner.sign(signingInput),
    ))));
    if (
      signedManifest.schemaVersion !== manifestVersion
      || signedManifest.signature.keyId !== expectedSigningKeyId
      || !canonicalJsonEquals(payload, signedManifest.payload)
    ) {
      throw new DymodArchiveError(
        'MANIFEST_INVALID',
        'Manifest signer changed the frozen payload or schema version',
      );
    }
    return yield* assembleSignedDymodArchive(signedManifest, files, options, verifiedContext);
  }));
}

/** Reconstructs frozen signed bytes; it never invokes or requires a signer. */
export function rebuildSignedDymodArchive(
  input: Readonly<{ manifest: DymodManifestWire; files: readonly DymodArchiveContentFile[] }>,
  options: Omit<BuildDymodArchiveOptions, 'manifestSigner'>,
): Promise<BuiltDymodArchive> {
  return runPromise(Effect.gen(function* () {
    options.signal?.throwIfAborted();
    const files = snapshotFiles(input.files, options.filesOwned);
    const manifest = dymodManifestCodec.decodeWire(input.manifest);
    if (manifest.signature.keyId !== options.expectedSigningKeyId) {
      throw new DymodArchiveError('SIGNATURE_INVALID', 'Manifest key differs from the frozen plan');
    }
    options.signatureVerifier.verify(manifest);
    // A fresh build proved this closure before signing the same payload and files.
    const verifiedContext = assertDymodArchiveClosure(manifest, files, options.verificationContext);
    return yield* assembleSignedDymodArchive(manifest, files, options, verifiedContext);
  }));
}
