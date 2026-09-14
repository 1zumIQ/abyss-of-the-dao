import 'server-only';

import {
  artifactDownloadCapabilityResponseCodec,
  artifactDownloadCapabilityResponseDataSchemaV1,
  type ArtifactDownloadCapabilityResponseDataV1,
} from '@/modules/registry/domain';

import { runArtifactDownloadStep } from './artifact-download-diagnostics';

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

  async function checkFile(
    input: ArtifactDownloadServiceInput,
  ) {
    return runArtifactDownloadStep('file-check', async () => {
      const admission = await options.loadAdmission(input);
      const fact = await options.loadPrivateFact(input);
      if (fact === null || !sameArtifact(admission, fact)) {
        throw new ArtifactDownloadServiceError();
      }
      return fact;
    });
  }

  return Object.freeze({
    async preflight(input) {
      const fact = await checkFile(input);
      return Object.freeze({
        packageId: fact.packageId,
        version: fact.version,
        artifact: fact.artifact,
        signingKeyId: fact.signingKeyId,
      });
    },
    async issue(input) {
      const artifact = await checkFile(input);

      const { data, issuedAtMs } = await runArtifactDownloadStep('signing', async () => {
        const issuedAtMs = now();
        if (!Number.isSafeInteger(issuedAtMs) || issuedAtMs < 0) {
          throw new ArtifactDownloadServiceError();
        }
        const candidate = await options.signer({
          pathname: artifact.pathname,
          issuedAtMs,
        });
        if (Date.parse(candidate.validUntil) !== issuedAtMs + ARTIFACT_DOWNLOAD_CAPABILITY_TTL_MS) {
          throw new ArtifactDownloadServiceError();
        }
        const data = artifactDownloadCapabilityResponseDataSchemaV1.parse({
          packageId: artifact.packageId,
          version: artifact.version,
          artifact: artifact.artifact,
          signingKeyId: artifact.signingKeyId,
          download: candidate,
        });
        return { data, issuedAtMs };
      });

      await runArtifactDownloadStep('counting', () => options.counts.record({
        identifier: input.consumerIdentifier,
        packageId: artifact.packageId,
        version: artifact.version,
        artifactSha256: artifact.artifact.sha256,
        now: new Date(issuedAtMs),
      }));

      // Encode/decode once at the service boundary so only the current writer
      // shape can reach the HTTP adapter.
      return artifactDownloadCapabilityResponseCodec.decode(
        artifactDownloadCapabilityResponseCodec.encode(data),
      ).data;
    },
  });
}
