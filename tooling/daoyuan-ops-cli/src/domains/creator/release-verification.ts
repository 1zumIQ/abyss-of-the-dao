import { createHash } from 'node:crypto';

import { failed, OperationOutcomeError } from '@daoyuan/cli/operation';
import type { OperatorClient } from '@daoyuan/cli/operator';
import { workshopDymodPublicKeyRegistryEnvelopeSchemaV1 } from '@daoyuan/domain/dymod/contracts';
import { DYMOD_MAX_ARTIFACT_BYTES } from '@daoyuan/domain/dymod/build-profile';
import type { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import {
  artifactDownloadCapabilityResponseCodec,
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

import { contentDigest, sameContent, type LocalRegexArtifact } from './artifact';

/**
 * Proves that a published release carries the local Regex artifact. The
 * release identity comes from the target's signed Registry snapshot and the
 * private artifact route, never from the local file; the archive signature
 * and signed contents are checked by the shared transport verifier.
 */
const DYMOD_KEYS_PATH = '/workshop/api/registry/dymod-keys';
const ARTIFACT_SHA256_HEADER = 'X-Daoyuan-Artifact-SHA256';
const ARTIFACT_BYTE_LENGTH_HEADER = 'X-Daoyuan-Artifact-Byte-Length';

/** The current Registry snapshot does not list the release yet; a later snapshot may. */
export class ReleaseNotListedError extends OperationOutcomeError {
  constructor(message: string, options?: ErrorOptions) {
    super('failed', message, options);
  }
}

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/** Public, unauthenticated bytes (snapshot, content and capability URLs); never sends the operator token. */
async function fetchBytes(url: string, limit: number, signal: AbortSignal): Promise<Uint8Array> {
  let response: Response;
  try {
    response = await fetch(url, { headers: { Accept: '*/*' }, redirect: 'error', cache: 'no-store', signal });
  } catch (error) {
    throw failed(`Could not reach ${new URL(url).origin}${new URL(url).pathname}`, { cause: error });
  }
  if (response.status !== 200) {
    throw failed(`${new URL(url).origin}${new URL(url).pathname} answered HTTP ${response.status}`);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > limit) throw failed(`${new URL(url).pathname} exceeds ${limit} bytes`);
  return bytes;
}

export type RegistryRelease = Readonly<{
  packageId: string;
  version: string;
  artifact: Readonly<{ sha256: string; byteLength: number; mediaType: typeof DYMOD_ARTIFACT_MEDIA_TYPE }>;
  releaseDocument: Readonly<{ sha256: string; byteLength: number }>;
  releaseDocumentBytes: Uint8Array;
  document: Awaited<ReturnType<typeof verifyReleaseDocumentBytesAgainstIndexReleaseV1>>['wire'];
  generation: string;
}>;

export async function readPublicKeyRegistry(client: OperatorClient) {
  return (await client.json({ path: DYMOD_KEYS_PATH, schema: workshopDymodPublicKeyRegistryEnvelopeSchemaV1 })).data;
}

/**
 * The release's recorded identity and ReleaseDocument bytes from the target's
 * current signed Registry snapshot. A release the snapshot does not list yet
 * fails, so callers can retry until the snapshot catches up.
 */
export async function readRegistryRelease(
  client: OperatorClient,
  keys: Awaited<ReturnType<typeof readPublicKeyRegistry>>,
  release: Readonly<{ packageId: string; version: string }>,
  signal: AbortSignal,
): Promise<RegistryRelease> {
  const descriptorBytes = await fetchBytes(client.url(REGISTRY_DISCOVERY_PATH_V1), REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES, signal);
  let descriptor;
  try {
    descriptor = (await decodeRegistrySnapshotDescriptorCanonicalBytesV1(descriptorBytes)).wire;
    const key = keys.data.keys[descriptor.signature.keyId];
    if (descriptor.trustDomain !== client.target || keys.data.trustDomain !== client.target || !key) {
      throw new Error('The Registry snapshot is not signed for this target');
    }
    await verifyRegistrySnapshotDescriptorSignaturePrimitiveV1(descriptor, {
      trustDomain: descriptor.trustDomain,
      keyId: descriptor.signature.keyId,
      rawPublicKey: Uint8Array.from(Buffer.from(key.value, 'base64url')),
    });
    assertRegistrySnapshotDescriptorFreshAtV1(descriptor, Date.now());
  } catch (error) {
    throw failed(`The ${client.target} Registry snapshot descriptor did not verify`, { cause: error });
  }
  const indexBytes = await fetchBytes(new URL(descriptor.indexPath, descriptor.contentBaseUrl).href, REGISTRY_INDEX_MAX_CANONICAL_BYTES, signal);
  let index;
  try {
    index = (await verifyRegistryIndexBytesAgainstDescriptorV1(descriptor, indexBytes)).current;
  } catch (error) {
    throw failed(`The ${client.target} Registry Index does not match its signed descriptor`, { cause: error });
  }
  const listed = index.packages.find((candidate) => candidate.packageId === release.packageId);
  let available;
  try {
    available = listed === undefined ? undefined : decodeRegistryAvailablePackage(listed);
  } catch {
    available = undefined;
  }
  const indexed = available?.releases.find((candidate) => candidate.version === release.version);
  if (!available || !indexed || indexed.availability !== 'available') {
    throw new ReleaseNotListedError(`${release.packageId}@${release.version} is not an available release in Registry generation ${descriptor.generation} yet`);
  }
  const releaseDocumentBytes = await fetchBytes(
    new URL(indexed.releaseDocument.pathname, descriptor.contentBaseUrl).href,
    RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
    signal,
  );
  let document;
  try {
    document = (await verifyReleaseDocumentBytesAgainstIndexReleaseV1(available, release.version, releaseDocumentBytes)).wire;
  } catch (error) {
    throw failed(`The ReleaseDocument of ${release.packageId}@${release.version} does not match the Registry Index`, { cause: error });
  }
  return {
    packageId: release.packageId,
    version: release.version,
    artifact: indexed.artifact,
    releaseDocument: { sha256: indexed.releaseDocument.sha256, byteLength: indexed.releaseDocument.byteLength },
    releaseDocumentBytes,
    document,
    generation: descriptor.generation,
  };
}

/** Downloads the private artifact through the operator's capability and checks it against the recorded identity. */
async function downloadArtifact(client: OperatorClient, recorded: RegistryRelease, signal: AbortSignal) {
  const path = registryArtifactDownloadApiPath(recorded.packageId, recorded.version);
  const headers = await client.head(path);
  const headSha256 = headers.get(ARTIFACT_SHA256_HEADER);
  const headByteLength = Number(headers.get(ARTIFACT_BYTE_LENGTH_HEADER));
  if (headSha256 !== recorded.artifact.sha256 || headByteLength !== recorded.artifact.byteLength) {
    throw failed(`The artifact route reports ${headSha256 ?? 'no'} SHA-256 and ${headByteLength} bytes, not the Registry's ${recorded.artifact.sha256} and ${recorded.artifact.byteLength}`);
  }
  const capability = (await client.json({ path, schema: artifactDownloadCapabilityResponseCodec.decodedSchema })).data.data;
  if (
    capability.packageId !== recorded.packageId
    || capability.version !== recorded.version
    || !sameContent(capability.artifact, recorded.artifact)
  ) {
    throw failed('The artifact download capability does not name the recorded release artifact');
  }
  const bytes = await fetchBytes(capability.download.url, DYMOD_MAX_ARTIFACT_BYTES, signal);
  const digest = sha256(bytes);
  if (digest !== recorded.artifact.sha256 || bytes.byteLength !== recorded.artifact.byteLength) {
    throw failed(`The downloaded artifact has SHA-256 ${digest} and ${bytes.byteLength} bytes, not the recorded ${recorded.artifact.sha256} and ${recorded.artifact.byteLength}`);
  }
  return { bytes, signingKeyId: capability.signingKeyId };
}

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
export type VerificationStep = <T>(name: string, run: () => Promise<T>) => Promise<T>;

export async function verifyPublishedRegex(
  client: OperatorClient,
  release: Readonly<{ packageId: string; version: string }>,
  artifact: LocalRegexArtifact,
  options: Readonly<{ signal: AbortSignal; step: VerificationStep }>,
): Promise<VerifiedRelease> {
  const { signal, step } = options;
  const keys = await step('read-key-registry', () => readPublicKeyRegistry(client));
  const recorded = await step('read-registry-release', () => readRegistryRelease(client, keys, release, signal));
  const downloaded = await step('download-artifact', () => downloadArtifact(client, recorded, signal));
  const material = await step('verify-signature', async () => {
    try {
      return await verifyWorkshopDymodRelease(keys, {
        release: {
          packageId: recorded.packageId,
          version: recorded.version,
          artifact: { ...recorded.artifact },
          releaseDocumentSha256: recorded.releaseDocument.sha256,
        },
        releaseDocumentBytes: recorded.releaseDocumentBytes,
        artifactBytes: downloaded.bytes,
      });
    } catch (error) {
      throw failed(`The signed .dymod of ${release.packageId}@${release.version} did not verify`, { cause: error });
    }
  });
  return step('compare-content', async () => {
    const entry = material.entries.find((candidate) => (
      candidate.kind === 'regex' && (candidate.content as { id?: unknown }).id === artifact.content.id
    ));
    if (!entry) throw failed(`The signed release has no Regex entry with ID ${artifact.content.id}`);
    if (!sameContent(entry.content, artifact.content)) {
      throw failed(`The signed Regex entry ${entry.entryId} differs from ${artifact.path} (signed ${contentDigest(entry.content)}, local ${artifact.digest})`);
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
  });
}
