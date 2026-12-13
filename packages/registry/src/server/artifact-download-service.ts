import 'server-only';

import {
  artifactDownloadCapabilityResponseDataSchemaV1,
  type ArtifactDownloadCapabilityResponseDataV1,
} from '@daoyuan/domain/registry/artifact-download';

import * as Effect from 'effect/Effect';

import { runServerEffect } from '@daoyuan/monitoring/effect';

import { portStep } from '@daoyuan/effect-kit/ports';

import { artifactDownloadStep, type ArtifactDownloadStepClock } from './artifact-download-diagnostics';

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

  const diagnostics = (input: ArtifactDownloadServiceInput) => ({
    packageId: input.packageId,
    version: input.version,
  });

  const checkFile = (input: ArtifactDownloadServiceInput) => artifactDownloadStep('file-check', Effect.gen(function* () {
    const admission = yield* portStep(() => options.loadAdmission(input));
    const fact = yield* portStep(() => options.loadPrivateFact(input));
    if (fact === null || !sameArtifact(admission, fact)) {
      return yield* Effect.fail(new ArtifactDownloadServiceError());
    }
    return fact;
  }), diagnostics(input), stepClock);

  const preflight = Effect.fn('registry.artifact-download.preflight')(function* (input: ArtifactDownloadServiceInput) {
    const fact = yield* checkFile(input);
    return Object.freeze({
      packageId: fact.packageId,
      version: fact.version,
      artifact: fact.artifact,
      signingKeyId: fact.signingKeyId,
    });
  });

  const issue = Effect.fn('registry.artifact-download.issue')(function* (
    input: Parameters<ArtifactDownloadService['issue']>[0],
  ) {
    const artifact = yield* checkFile(input);

    const { data, issuedAtMs } = yield* artifactDownloadStep('signing', Effect.gen(function* () {
      const issuedAtMs = now();
      if (!Number.isSafeInteger(issuedAtMs) || issuedAtMs < 0) {
        return yield* Effect.fail(new ArtifactDownloadServiceError());
      }
      const candidate = yield* portStep(() => options.signer({
        pathname: artifact.pathname,
        issuedAtMs,
      }));
      if (Date.parse(candidate.validUntil) !== issuedAtMs + ARTIFACT_DOWNLOAD_CAPABILITY_TTL_MS) {
        return yield* Effect.fail(new ArtifactDownloadServiceError());
      }
      const data = artifactDownloadCapabilityResponseDataSchemaV1.parse({
        packageId: artifact.packageId,
        version: artifact.version,
        artifact: artifact.artifact,
        signingKeyId: artifact.signingKeyId,
        download: candidate,
      });
      return { data, issuedAtMs };
    }), diagnostics(input), stepClock);

    yield* artifactDownloadStep('counting', portStep(() => options.counts.record({
      identifier: input.consumerIdentifier,
      packageId: artifact.packageId,
      version: artifact.version,
      artifactSha256: artifact.artifact.sha256,
      now: new Date(issuedAtMs),
    })), diagnostics(input), stepClock);

    // Validated once above; the HTTP adapter wraps it without parsing it again.
    return data;
  });

  return Object.freeze({
    preflight: (input) => runServerEffect(preflight(input)),
    issue: (input) => runServerEffect(issue(input)),
  });
}
