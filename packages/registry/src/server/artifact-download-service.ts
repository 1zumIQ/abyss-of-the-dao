import 'server-only';

import {
  artifactDownloadCapabilityResponseDataSchemaV1,
  type ArtifactDownloadCapabilityResponseDataV1,
} from '@daoyuan/domain/registry/artifact-download';

import { runArtifactDownloadStep, type ArtifactDownloadStepClock } from './artifact-download-diagnostics';

import type {
  ArtifactDownloadCountAuthority,
} from './artifact-download-metrics';
import type {
  MaterializedArtifactAdmissionLoader,
  MaterializedArtifactAdmissionV1,
} from './materialized/artifact';
import type {
  PrivateArtifactFactV1,
} from './private-artifact-fact';
import {
  ARTIFACT_DOWNLOAD_CAPABILITY_TTL_MS,
  type PrivateArtifactSigner,
} from './private-artifact-signer-port';

type ArtifactDownloadServiceInput = Readonly<{
  packageId: string;
  version: string;
}>;

type ArtifactDownloadPreflight = Readonly<{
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

class ArtifactDownloadServiceError extends Error {
  readonly code = 'ARTIFACT_DOWNLOAD_UNAVAILABLE' as const;

  constructor(options?: ErrorOptions) {
    super('Artifact download is unavailable', options);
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
  /** Times each step for its failure diagnostics; `performance.now` by default. */
  stepClock?: ArtifactDownloadStepClock;
}>): ArtifactDownloadService {
  const now = options.now ?? Date.now;
  const { stepClock } = options;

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
    }, { packageId: input.packageId, version: input.version }, stepClock);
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
      }, { packageId: input.packageId, version: input.version }, stepClock);

      await runArtifactDownloadStep('counting', () => options.counts.record({
        identifier: input.consumerIdentifier,
        packageId: artifact.packageId,
        version: artifact.version,
        artifactSha256: artifact.artifact.sha256,
        now: new Date(issuedAtMs),
      }), { packageId: input.packageId, version: input.version }, stepClock);

      // Validated once above; the HTTP adapter wraps it without parsing it again.
      return data;
    },
  });
}
