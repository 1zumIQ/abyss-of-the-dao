import 'server-only';

import {
  artifactDownloadCapabilityResponseCodec,
  artifactDownloadCapabilityResponseDataSchemaV1,
  type ArtifactDownloadCapabilityResponseDataV1,
} from '@/modules/registry/domain';

import type {
  ArtifactDownloadCountAuthority,
} from './artifact-download-metrics';
import type {
  MaterializedArtifactAdmissionLoader,
  MaterializedArtifactAdmissionV1,
} from './materialized-artifact';
import type {
  PrivateArtifactFactV1,
} from './private-artifact-fact';
import {
  ARTIFACT_DOWNLOAD_CAPABILITY_TTL_MS,
  type PrivateArtifactSigner,
} from './private-artifact-signer-port';

export type ArtifactDownloadServiceInput = Readonly<{
  packageId: string;
  version: string;
}>;

export type ArtifactDownloadPreflight = Readonly<{
  packageId: string;
  version: string;
  artifact: MaterializedArtifactAdmissionV1['artifact'];
  signingKeyId: string;
}>;

export type ArtifactDownloadService = Readonly<{
  preflight(input: ArtifactDownloadServiceInput): Promise<ArtifactDownloadPreflight>;
  issue(input: ArtifactDownloadServiceInput & Readonly<{
    consumerIdentifier: string;
  }>): Promise<ArtifactDownloadCapabilityResponseDataV1>;
}>;

export class ArtifactDownloadServiceError extends Error {
  readonly code = 'ARTIFACT_DOWNLOAD_UNAVAILABLE' as const;

  constructor() {
    super('Artifact download is unavailable');
    this.name = 'ArtifactDownloadServiceError';
  }
}

function sameArtifact(
  admission: MaterializedArtifactAdmissionV1,
  fact: PrivateArtifactFactV1,
): boolean {
  return admission.packageId === fact.packageId
    && admission.version === fact.version
    && admission.artifact.sha256 === fact.artifact.sha256
    && admission.artifact.byteLength === fact.artifact.byteLength
    && admission.artifact.mediaType === fact.artifact.mediaType;
}

export function createArtifactDownloadService(options: Readonly<{
  loadAdmission: MaterializedArtifactAdmissionLoader;
  loadPrivateFact: (
    input: ArtifactDownloadServiceInput,
  ) => Promise<PrivateArtifactFactV1 | null>;
  signer: PrivateArtifactSigner;
  counts: ArtifactDownloadCountAuthority;
  now?: () => number;
}>): ArtifactDownloadService {
  const now = options.now ?? Date.now;

  async function preflight(
    input: ArtifactDownloadServiceInput,
  ): Promise<ArtifactDownloadPreflight> {
    const admission = await options.loadAdmission(input);
    const fact = await options.loadPrivateFact(input);
    if (fact === null || !sameArtifact(admission, fact)) {
      throw new ArtifactDownloadServiceError();
    }
    return Object.freeze({
      packageId: admission.packageId,
      version: admission.version,
      artifact: admission.artifact,
      signingKeyId: fact.signingKeyId,
    });
  }

  return Object.freeze({
    preflight,
    async issue(input) {
      const admission = await options.loadAdmission(input);
      const fact = await options.loadPrivateFact(input);
      if (fact === null || !sameArtifact(admission, fact)) {
        throw new ArtifactDownloadServiceError();
      }

      const issuedAtMs = now();
      if (!Number.isSafeInteger(issuedAtMs) || issuedAtMs < 0) {
        throw new ArtifactDownloadServiceError();
      }
      // Keep the candidate URL in this stack frame only. Any count failure
      // rejects before the capability Envelope is constructed.
      const candidate = await options.signer({
        pathname: fact.pathname,
        issuedAtMs,
      });
      if (
        Date.parse(candidate.validUntil)
          !== issuedAtMs + ARTIFACT_DOWNLOAD_CAPABILITY_TTL_MS
      ) {
        throw new ArtifactDownloadServiceError();
      }

      await options.counts.record({
        identifier: input.consumerIdentifier,
        packageId: fact.packageId,
        version: fact.version,
        artifactSha256: fact.artifact.sha256,
        now: new Date(issuedAtMs),
      });

      const data = artifactDownloadCapabilityResponseDataSchemaV1.parse({
        packageId: admission.packageId,
        version: admission.version,
        artifact: admission.artifact,
        signingKeyId: fact.signingKeyId,
        download: candidate,
      });
      // Encode/decode once at the service boundary so only the current writer
      // shape can reach the HTTP adapter.
      return artifactDownloadCapabilityResponseCodec.decode(
        artifactDownloadCapabilityResponseCodec.encode(data),
      ).data;
    },
  });
}
