import 'server-only';

import {
  artifactDownloadCapabilityResponseDataSchemaV1,
  type ArtifactDownloadCapabilityResponseDataV1,
} from '@daoyuan/domain/registry/artifact-download';

import * as Effect from 'effect/Effect';


import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { artifactDownloadStep, type ArtifactDownloadStepClock } from './artifact-download-diagnostics';

import type {
  ArtifactDownloadCountAuthority,
} from './artifact-download-metrics';
import {
  requireAdmittedArtifactFact,
  type MaterializedArtifactAdmissionLoader,
  type MaterializedArtifactAdmissionV1,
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

  constructor(
    readonly reason: 'clock_invalid' | 'capability_expiry_mismatch' | 'capability_invalid',
    options?: ErrorOptions,
  ) {
    super('Artifact download is unavailable', options);
    this.name = 'ArtifactDownloadServiceError';
  }
}

export function createArtifactDownloadService(options: Readonly<{
  loadAdmission: MaterializedArtifactAdmissionLoader;
  loadPrivateFact: (
    input: ArtifactDownloadServiceInput,
  ) => Promise<PrivateArtifactFactV1>;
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
    return yield* requireAdmittedArtifactFact(admission, yield* portStep(() => options.loadPrivateFact(input)));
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
        return yield* Effect.fail(new ArtifactDownloadServiceError('clock_invalid'));
      }
      const candidate = yield* portStep(() => options.signer({
        pathname: artifact.pathname,
        issuedAtMs,
      }));
      if (Date.parse(candidate.validUntil) !== issuedAtMs + ARTIFACT_DOWNLOAD_CAPABILITY_TTL_MS) {
        return yield* Effect.fail(new ArtifactDownloadServiceError('capability_expiry_mismatch'));
      }
      const capability = artifactDownloadCapabilityResponseDataSchemaV1.safeParse({
        packageId: artifact.packageId,
        version: artifact.version,
        artifact: artifact.artifact,
        signingKeyId: artifact.signingKeyId,
        download: candidate,
      });
      if (!capability.success) {
        return yield* Effect.fail(new ArtifactDownloadServiceError('capability_invalid', { cause: capability.error }));
      }
      return { data: capability.data, issuedAtMs };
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
    preflight: (input) => runPromise(preflight(input)),
    issue: (input) => runPromise(issue(input)),
  });
}
