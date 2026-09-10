import 'server-only';

import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import {
  Uint8ArrayReader,
  Uint8ArrayWriter,
  ZipWriter,
} from '@zip.js/zip.js';

import {
  DYMOD_ARCHIVE_BUILD_PROFILE_V1,
  createDymodZipEpochLocalDate,
  dymodKeyIdSchema,
  dymodManifestCodec,
  dymodManifestPayloadSchemaV1,
  dymodManifestPayloadSchemaV2,
  dymodManifestPayloadSourceSchemaV1,
  dymodManifestPayloadSourceSchemaV2,
  getDymodEntryByteLimit,
  type DymodManifestWire,
  type DymodManifestV2,
  type DymodManifestPayloadSourceV1,
  type DymodManifestPayloadSourceV2,
} from '@/modules/dymod/domain';
import type { ManifestPayloadV1, ManifestPayloadV2 } from '@/modules/content/domain';

import {
  assertDymodArchiveClosure,
  type DymodArchiveContentFile,
  type DymodArchiveVerificationContextV1,
} from './archive-closure';
import { DymodArchiveError } from './archive-errors';
import { compareDymodUtf8Paths } from './archive-profile';
import {
  readDymodArchive,
  type DymodManifestSignatureVerifier,
  type VerifiedDymodArchive,
} from './archive-reader';
import type { DymodManifestSigner } from './signing';

const utf8Encoder = new TextEncoder();

function createDymodBufferedEntryStream(): TransformStream<Uint8Array, Uint8Array> {
  // zip.js defaults to an infinite readable queue for buffered entries. Node
  // accepts that value, while workerd correctly rejects it at the Web Streams
  // boundary. Publication inputs already have a stricter byte limit, so a
  // finite queue can preserve the same non-blocking buffering semantics in
  // both runtimes without changing the deterministic archive bytes.
  return new TransformStream<Uint8Array, Uint8Array>(
    undefined,
    undefined,
    {
      highWaterMark: DYMOD_ARCHIVE_BUILD_PROFILE_V1.limits.maxArtifactBytes,
      size: (chunk) => chunk.byteLength,
    },
  );
}

export type BuildDymodArchiveInput = Readonly<{
  manifestVersion?: 1 | 2;
  manifestPayloadSource: DymodManifestPayloadSourceV1 | DymodManifestPayloadSourceV2;
  files: readonly DymodArchiveContentFile[];
}>;

export type BuildDymodArchiveOptions = Readonly<{
  expectedSigningKeyId: string;
  manifestSigner: DymodManifestSigner;
  signatureVerifier: DymodManifestSignatureVerifier;
  verificationContext: DymodArchiveVerificationContextV1;
  signal?: AbortSignal;
}>;

export type BuiltDymodArchive = VerifiedDymodArchive & Readonly<{
  artifactBytes: Uint8Array;
}>;

function snapshotFiles(
  files: readonly DymodArchiveContentFile[],
): readonly DymodArchiveContentFile[] {
  const { limits } = DYMOD_ARCHIVE_BUILD_PROFILE_V1;
  if (files.length + 1 > limits.maxArchiveEntries) {
    throw new DymodArchiveError(
      'ARCHIVE_ENTRY_LIMIT_EXCEEDED',
      `Archive exceeds ${limits.maxArchiveEntries} entries`,
    );
  }
  let payloadBytes = 0;
  const seenPaths = new Set<string>();
  for (const file of files) {
    const ownKeys = typeof file === 'object' && file !== null
      ? Reflect.ownKeys(file)
      : [];
    const pathDescriptor = typeof file === 'object' && file !== null
      ? Object.getOwnPropertyDescriptor(file, 'path')
      : undefined;
    const bytesDescriptor = typeof file === 'object' && file !== null
      ? Object.getOwnPropertyDescriptor(file, 'bytes')
      : undefined;
    if (
      typeof file !== 'object'
      || file === null
      || ownKeys.length !== 2
      || !ownKeys.includes('path')
      || !ownKeys.includes('bytes')
      || !pathDescriptor?.enumerable
      || !('value' in pathDescriptor)
      || typeof pathDescriptor.value !== 'string'
      || !bytesDescriptor?.enumerable
      || !('value' in bytesDescriptor)
      || !(bytesDescriptor.value instanceof Uint8Array)
      || seenPaths.has(pathDescriptor.value)
    ) {
      throw new DymodArchiveError(
        'FILE_INVENTORY_INVALID',
        'Build files must have unique string paths and Uint8Array bytes',
      );
    }
    const path = pathDescriptor.value;
    const bytes = bytesDescriptor.value;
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
    bytes: Uint8Array.from(bytes),
  }));
  snapshots.sort((left, right) => compareDymodUtf8Paths(left.path, right.path));
  return Object.freeze(snapshots);
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function deepFreezePayload<T>(payload: T): T {
  const snapshot = structuredClone(payload);
  const freeze = (value: unknown, visited = new WeakSet<object>()): void => {
    if (typeof value !== 'object' || value === null || visited.has(value)) return;
    visited.add(value);
    Object.values(value).forEach((child) => freeze(child, visited));
    Object.freeze(value);
  };
  freeze(snapshot);
  return snapshot;
}

function encodeAndAssertArchiveSize(
  manifest: DymodManifestWire,
  files: readonly DymodArchiveContentFile[],
): Uint8Array {
  const manifestBytes = utf8Encoder.encode(requireCanonicalJson(dymodManifestCodec.decodeWire(manifest)));
  const { limits } = DYMOD_ARCHIVE_BUILD_PROFILE_V1;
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
  return manifestBytes;
}

async function assembleSignedDymodArchive(
  manifest: DymodManifestWire,
  files: readonly DymodArchiveContentFile[],
  options: Omit<BuildDymodArchiveOptions, 'manifestSigner'>,
): Promise<BuiltDymodArchive> {
  assertDymodArchiveClosure(manifest, files, options.verificationContext);

  const manifestBytes = encodeAndAssertArchiveSize(manifest, files);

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

  const output = new Uint8ArrayWriter();
  const profile = DYMOD_ARCHIVE_BUILD_PROFILE_V1;
  const zipWriter = new ZipWriter(output, {
    bufferedWrite: true,
    compressionMethod: profile.compressionMethod,
    createTempStream: createDymodBufferedEntryStream,
    dataDescriptor: profile.dataDescriptor,
    extendedTimestamp: false,
    internalFileAttributes: profile.internalFileAttributes,
    keepOrder: true,
    lastModDate: createDymodZipEpochLocalDate(),
    level: 0,
    msDosCompatible: false,
    signal: options.signal,
    unixMode: profile.unixMode,
    useUnicodeFileNames: profile.utf8Flag,
    useWebWorkers: false,
    version: profile.versionNeededToExtract,
    versionMadeBy: profile.versionMadeBy,
    zip64: profile.zip64,
  });
  let writerClosed = false;
  let artifactBytes: Uint8Array;
  try {
    for (const file of orderedFiles) {
      options.signal?.throwIfAborted();
      await zipWriter.add(file.path, new Uint8ArrayReader(file.bytes), {
        comment: profile.entryComment,
        directory: false,
        extraField: new Map(),
      });
    }
    artifactBytes = Uint8Array.from(await zipWriter.close(
      new Uint8Array(0),
      { zip64: false },
    ));
    writerClosed = true;
  } catch (error) {
    if (!writerClosed) {
      await zipWriter.close(new Uint8Array(0), { zip64: false }).catch(() => undefined);
    }
    if (error instanceof DymodArchiveError || options.signal?.aborted) throw error;
    throw new DymodArchiveError(
      'ARCHIVE_STRUCTURE_INVALID',
      'Archive writer could not assemble the deterministic container',
      { cause: error },
    );
  }
  const verified = await readDymodArchive(artifactBytes, {
    expectedSigningKeyId: options.expectedSigningKeyId,
    signatureVerifier: options.signatureVerifier,
    verificationContext: options.verificationContext,
    signal: options.signal,
  });
  const immutableArtifactBytes = Uint8Array.from(artifactBytes);
  return Object.freeze({
    ...verified,
    manifest: verified.manifest,
    get artifactBytes() {
      return Uint8Array.from(immutableArtifactBytes);
    },
  });
}

/**
 * Builds the complete signed artifact without leaving hashing, manifest
 * assembly, signing order, or readback verification to Workflow callers.
 */
export function buildDymodArchive(
  input: Readonly<{ manifestVersion?: 2; manifestPayloadSource: DymodManifestPayloadSourceV2; files: readonly DymodArchiveContentFile[] }>,
  options: BuildDymodArchiveOptions,
): Promise<Omit<BuiltDymodArchive, 'manifest'> & Readonly<{ manifest: DymodManifestV2 }>>;
export function buildDymodArchive(input: BuildDymodArchiveInput, options: BuildDymodArchiveOptions): Promise<BuiltDymodArchive>;
export async function buildDymodArchive(
  input: BuildDymodArchiveInput,
  options: BuildDymodArchiveOptions,
): Promise<BuiltDymodArchive> {
  options.signal?.throwIfAborted();
  // Limits are checked before any untrusted file bytes are duplicated.
  const files = snapshotFiles(input.files);
  const manifestVersion = input.manifestVersion ?? 2;
  let payloadSourceSnapshot: DymodManifestPayloadSourceV1 | DymodManifestPayloadSourceV2;
  try {
    payloadSourceSnapshot = (manifestVersion === 1
      ? dymodManifestPayloadSourceSchemaV1 : dymodManifestPayloadSourceSchemaV2).parse(
      input.manifestPayloadSource,
    );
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
  let parsedPayload: ManifestPayloadV1 | ManifestPayloadV2;
  try {
    parsedPayload = (manifestVersion === 1 ? dymodManifestPayloadSchemaV1 : dymodManifestPayloadSchemaV2).parse(rawPayload);
  } catch (error) {
    throw new DymodArchiveError(
      'MANIFEST_INVALID',
      'Manifest payload source does not match the selected historical schema',
      { cause: error },
    );
  }
  const payload = deepFreezePayload(parsedPayload);
  const expectedSigningKeyId = dymodKeyIdSchema.parse(options.expectedSigningKeyId);
  if (options.manifestSigner.keyId !== expectedSigningKeyId) {
    throw new DymodArchiveError(
      'SIGNATURE_INVALID',
      'Manifest signer does not match the frozen expected signing key',
    );
  }
  const provisionalManifest = deepFreezePayload(dymodManifestCodec.decodeWire({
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
  assertDymodArchiveClosure(provisionalManifest, files, options.verificationContext);
  const canonicalPayloadBeforeSigning = requireCanonicalJson(payload);
  const signedManifest = dymodManifestCodec.decodeWire(await Promise.resolve(
    options.manifestSigner.sign(provisionalManifest.schemaVersion === 1
      ? { schemaVersion: 1, payload: provisionalManifest.payload }
      : { schemaVersion: 2, payload: provisionalManifest.payload }),
  ));
  if (
    signedManifest.schemaVersion !== manifestVersion
    || signedManifest.signature.keyId !== expectedSigningKeyId
    || requireCanonicalJson(payload) !== canonicalPayloadBeforeSigning
    || requireCanonicalJson(signedManifest.payload) !== canonicalPayloadBeforeSigning
  ) {
    throw new DymodArchiveError(
      'MANIFEST_INVALID',
      'Manifest signer changed the frozen payload or schema version',
    );
  }
  return assembleSignedDymodArchive(signedManifest, files, options);
}

/** Reconstructs frozen signed bytes; it never invokes or requires a signer. */
export async function rebuildSignedDymodArchive(
  input: Readonly<{ manifest: DymodManifestWire; files: readonly DymodArchiveContentFile[] }>,
  options: Omit<BuildDymodArchiveOptions, 'manifestSigner'>,
): Promise<BuiltDymodArchive> {
  options.signal?.throwIfAborted();
  const files = snapshotFiles(input.files);
  const manifest = dymodManifestCodec.decodeWire(input.manifest);
  if (manifest.signature.keyId !== options.expectedSigningKeyId) {
    throw new DymodArchiveError('SIGNATURE_INVALID', 'Manifest key differs from the frozen plan');
  }
  options.signatureVerifier.verify(manifest);
  return assembleSignedDymodArchive(manifest, files, options);
}
