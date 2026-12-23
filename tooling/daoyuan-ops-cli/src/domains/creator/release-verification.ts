import { createHash } from 'node:crypto';

import { failureReferences } from '@daoyuan/cli/failure';
import { failed, OperationOutcomeError } from '@daoyuan/cli/operation';
import type { OperatorClient } from '@daoyuan/cli/operator';
import { workshopDymodPublicKeyRegistryEnvelopeSchemaV1 } from '@daoyuan/domain/dymod/contracts';
import { DYMOD_MAX_ARTIFACT_BYTES } from '@daoyuan/domain/dymod/build-profile';
import type { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import {
  artifactDownloadCapabilityResponseCodec,
  REGISTRY_ARTIFACT_BYTE_LENGTH_HEADER,
  REGISTRY_ARTIFACT_SHA256_HEADER,
  registryArtifactDownloadApiPath,
} from '@daoyuan/domain/registry/artifact-download';
import { REGISTRY_DISCOVERY_PATH_V1, REGISTRY_INDEX_MAX_CANONICAL_BYTES, REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES } from '@daoyuan/domain/registry/authority';
import {
  assertRegistrySnapshotDescriptorFreshAtV1,
  decodeRegistryAvailablePackage,
  decodeRegistrySnapshotDescriptorCanonicalBytesV1,
  verifyRegistryIndexBytesAgainstDescriptorV1,
  verifyRegistrySnapshotDescriptorSignaturePrimitiveV1,
  verifyReleaseDocumentBytesAgainstIndexReleaseV1,
} from '@daoyuan/domain/registry/snapshot';
import { RELEASE_DOCUMENT_MAX_CANONICAL_BYTES } from '@daoyuan/domain/registry/snapshot-limits';
import { verifyWorkshopDymodRelease } from '@daoyuan/rules/transport/verifier';
import * as Effect from 'effect/Effect';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

import { safeCanonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { decodeCanonicalBase64Url } from '@daoyuan/schema/base64';
import { contentDigest, type LocalRegexArtifact } from './artifact';

/**
 * Proves that a published release carries the local Regex artifact. The
 * release identity comes from the target's signed Registry snapshot and the
 * private artifact route, never from the local file; the archive signature
 * and signed contents are checked by the shared transport verifier.
 */
const DYMOD_KEYS_PATH = '/workshop/api/registry/dymod-keys';

/** The current Registry snapshot does not list the release yet; a later snapshot may. */
export class ReleaseNotListedError extends OperationOutcomeError {
  constructor(message: string, options?: ErrorOptions) {
    super('failed', message, options);
  }
}

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/** Public, unauthenticated bytes (snapshot, content and capability URLs); never sends the operator token. */
const fetchBytes = Effect.fn('ops-cli.creator.fetch-bytes')(function* (url: string, limit: number, signal: AbortSignal): Effect.fn.Return<Uint8Array, unknown> {
  const response = yield* portStep(() => fetch(url, { headers: { Accept: '*/*' }, redirect: 'error', cache: 'no-store', signal })).pipe(
    Effect.mapError((error) => failed(`Could not reach ${new URL(url).origin}${new URL(url).pathname}`, { cause: error })),
  );
  if (response.status !== 200) {
    return yield* Effect.fail(failed(`${new URL(url).origin}${new URL(url).pathname} answered HTTP ${response.status}${failureReferences(response.headers)}`));
  }
  const bytes = new Uint8Array((yield* awaitPort(response.arrayBuffer())));
  if (bytes.byteLength > limit) return yield* Effect.fail(failed(`${new URL(url).pathname} exceeds ${limit} bytes`));
  return bytes;
});

export type RegistryRelease = Readonly<{
  packageId: string;
  version: string;
  artifact: Readonly<{ sha256: string; byteLength: number; mediaType: typeof DYMOD_ARTIFACT_MEDIA_TYPE }>;
  releaseDocument: Readonly<{ sha256: string; byteLength: number }>;
  releaseDocumentBytes: Uint8Array;
  document: Awaited<ReturnType<typeof verifyReleaseDocumentBytesAgainstIndexReleaseV1>>['wire'];
  generation: string;
}>;

export const readPublicKeyRegistry = Effect.fn('ops-cli.creator.read-public-key-registry')(function* (client: OperatorClient) {
  return (yield* awaitPort(client.json({ path: DYMOD_KEYS_PATH, schema: workshopDymodPublicKeyRegistryEnvelopeSchemaV1 }))).data;
});

/**
 * The release's recorded identity and ReleaseDocument bytes from the target's
 * current signed Registry snapshot. A release the snapshot does not list yet
 * fails, so callers can retry until the snapshot catches up.
 */
export const readRegistryRelease = Effect.fn('ops-cli.creator.read-registry-release')(function* (
  client: OperatorClient,
  keys: Effect.Success<ReturnType<typeof readPublicKeyRegistry>>,
  release: Readonly<{ packageId: string; version: string }>,
  signal: AbortSignal,
): Effect.fn.Return<RegistryRelease, unknown> {
  const descriptorBytes = yield* fetchBytes(client.url(REGISTRY_DISCOVERY_PATH_V1), REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES, signal);
  const descriptor = yield* Effect.gen(function* () {
    const decoded = (yield* portStep(() => decodeRegistrySnapshotDescriptorCanonicalBytesV1(descriptorBytes))).wire;
    const key = keys.data.keys[decoded.signature.keyId];
    if (decoded.trustDomain !== client.target || keys.data.trustDomain !== client.target || !key) {
      return yield* Effect.fail(new Error('The Registry snapshot is not signed for this target'));
    }
    yield* portStep(() => verifyRegistrySnapshotDescriptorSignaturePrimitiveV1(decoded, {
      trustDomain: decoded.trustDomain,
      keyId: decoded.signature.keyId,
      rawPublicKey: decodeCanonicalBase64Url(key.value)!,
    }));
    yield* Effect.try({ try: () => assertRegistrySnapshotDescriptorFreshAtV1(decoded, Date.now()), catch: (cause) => cause });
    return decoded;
  }).pipe(Effect.mapError((error) => failed(`The ${client.target} Registry snapshot descriptor did not verify`, { cause: error })));
  const indexBytes = yield* fetchBytes(new URL(descriptor.indexPath, descriptor.contentBaseUrl).href, REGISTRY_INDEX_MAX_CANONICAL_BYTES, signal);
  const index = (yield* portStep(() => verifyRegistryIndexBytesAgainstDescriptorV1(descriptor, indexBytes)).pipe(
    Effect.mapError((error) => failed(`The ${client.target} Registry Index does not match its signed descriptor`, { cause: error })),
  )).current;
  const listed = index.packages.find((candidate) => candidate.packageId === release.packageId);
  let available;
  try {
    available = listed === undefined ? undefined : decodeRegistryAvailablePackage(listed);
  } catch {
    available = undefined;
  }
  const indexed = available?.releases.find((candidate) => candidate.version === release.version);
  if (!available || !indexed || indexed.availability !== 'available') {
    return yield* Effect.fail(new ReleaseNotListedError(`${release.packageId}@${release.version} is not an available release in Registry generation ${descriptor.generation} yet`));
  }
  const releaseDocumentBytes = yield* fetchBytes(
    new URL(indexed.releaseDocument.pathname, descriptor.contentBaseUrl).href,
    RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
    signal,
  );
  const document = (yield* portStep(() => verifyReleaseDocumentBytesAgainstIndexReleaseV1(available, release.version, releaseDocumentBytes)).pipe(
    Effect.mapError((error) => failed(`The ReleaseDocument of ${release.packageId}@${release.version} does not match the Registry Index`, { cause: error })),
  )).wire;
  return {
    packageId: release.packageId,
    version: release.version,
    artifact: indexed.artifact,
    releaseDocument: { sha256: indexed.releaseDocument.sha256, byteLength: indexed.releaseDocument.byteLength },
    releaseDocumentBytes,
    document,
    generation: descriptor.generation,
  };
});

/** Downloads the private artifact through the operator's capability and checks it against the recorded identity. */
const downloadArtifact = Effect.fn('ops-cli.creator.download-artifact')(function* (client: OperatorClient, recorded: RegistryRelease, signal: AbortSignal) {
  const path = registryArtifactDownloadApiPath(recorded.packageId, recorded.version);
  const headers = yield* awaitPort(client.head(path));
  const headSha256 = headers.get(REGISTRY_ARTIFACT_SHA256_HEADER);
  const headByteLength = Number(headers.get(REGISTRY_ARTIFACT_BYTE_LENGTH_HEADER));
  if (headSha256 !== recorded.artifact.sha256 || headByteLength !== recorded.artifact.byteLength) {
    return yield* Effect.fail(failed(`The artifact route reports ${headSha256 ?? 'no'} SHA-256 and ${headByteLength} bytes, not the Registry's ${recorded.artifact.sha256} and ${recorded.artifact.byteLength}`));
  }
  const capability = (yield* awaitPort(client.json({ path, schema: artifactDownloadCapabilityResponseCodec.decodedSchema }))).data.data;
  if (
    capability.packageId !== recorded.packageId
    || capability.version !== recorded.version
    || !safeCanonicalJsonEquals(capability.artifact, recorded.artifact)
  ) {
    return yield* Effect.fail(failed('The artifact download capability does not name the recorded release artifact'));
  }
  const bytes = yield* fetchBytes(capability.download.url, DYMOD_MAX_ARTIFACT_BYTES, signal);
  const digest = sha256(bytes);
  if (digest !== recorded.artifact.sha256 || bytes.byteLength !== recorded.artifact.byteLength) {
    return yield* Effect.fail(failed(`The downloaded artifact has SHA-256 ${digest} and ${bytes.byteLength} bytes, not the recorded ${recorded.artifact.sha256} and ${recorded.artifact.byteLength}`));
  }
  return { bytes, signingKeyId: capability.signingKeyId };
});

export type VerifiedRelease = Readonly<{
  packageId: string;
  version: string;
  registryGeneration: string;
  sha256: string;
  byteLength: number;
  releaseDocumentSha256: string;
  signingKeyId: string;
  entryId: string;
  contentDigest: string;
}>;

/** Runs one named part of the verification; a composite passes a runner that does not record. */
export type VerificationStep = <T>(name: string, run: Effect.Effect<T, unknown>) => Effect.Effect<T, unknown>;

export const verifyPublishedRegex = Effect.fn('ops-cli.creator.verify-published-regex')(function* (
  client: OperatorClient,
  release: Readonly<{ packageId: string; version: string }>,
  artifact: LocalRegexArtifact,
  options: Readonly<{ signal: AbortSignal; step: VerificationStep }>,
): Effect.fn.Return<VerifiedRelease, unknown> {
  const { signal, step } = options;
  const keys = yield* step('read-key-registry', readPublicKeyRegistry(client));
  const recorded = yield* step('read-registry-release', readRegistryRelease(client, keys, release, signal));
  const downloaded = yield* step('download-artifact', downloadArtifact(client, recorded, signal));
  const material = yield* step('verify-signature', portStep(() => verifyWorkshopDymodRelease(keys, {
    release: {
      packageId: recorded.packageId,
      version: recorded.version,
      artifact: { ...recorded.artifact },
      releaseDocumentSha256: recorded.releaseDocument.sha256,
    },
    releaseDocumentBytes: recorded.releaseDocumentBytes,
    artifactBytes: downloaded.bytes,
  })).pipe(
    Effect.mapError((error) => failed(`The signed .dymod of ${release.packageId}@${release.version} did not verify`, { cause: error })),
  ));
  return yield* step('compare-content', Effect.gen(function* () {
    const entry = material.entries.find((candidate) => (
      candidate.kind === 'regex' && (candidate.content as { id?: unknown }).id === artifact.content.id
    ));
    if (!entry) return yield* Effect.fail(failed(`The signed release has no Regex entry with ID ${artifact.content.id}`));
    if (!safeCanonicalJsonEquals(entry.content, artifact.content)) {
      return yield* Effect.fail(failed(`The signed Regex entry ${entry.entryId} differs from ${artifact.path} (signed ${contentDigest(entry.content)}, local ${artifact.digest})`));
    }
    return {
      packageId: recorded.packageId,
      version: recorded.version,
      registryGeneration: recorded.generation,
      sha256: recorded.artifact.sha256,
      byteLength: recorded.artifact.byteLength,
      releaseDocumentSha256: recorded.releaseDocument.sha256,
      signingKeyId: downloaded.signingKeyId,
      entryId: entry.entryId,
      contentDigest: artifact.digest,
    };
  }));
});
