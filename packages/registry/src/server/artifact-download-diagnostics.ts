import 'server-only';

import { z } from 'zod';

import { readFailureErrorChain } from '@daoyuan/monitoring/failure-phase';

type DownloadPhase = 'limiter' | 'file-check' | 'signing' | 'counting';

// Owner deadline codes; the Registry read mapping keeps them in the cause chain.
const TIMEOUT_CODES: ReadonlySet<unknown> = new Set([
  'WORKSHOP_ARTIFACT_REDIS_TIMEOUT',
  'WORKSHOP_REGISTRY_OBJECT_TIMEOUT',
  'WORKSHOP_BLOB_OPERATION_TIMEOUT',
  'WORKSHOP_BLOB_BODY_TIMEOUT',
]);

function isOwnedTimeout(cause: unknown, phase: DownloadPhase): boolean {
  try {
    return readFailureErrorChain(cause).some((error) => (
      TIMEOUT_CODES.has(Object.getOwnPropertyDescriptor(error, 'code')?.value)
      || ((phase === 'limiter' || phase === 'counting') && error instanceof Error && error.name === 'TimeoutError')
    ));
  } catch {
    // A hostile proxy must not replace the step failure.
    return false;
  }
}

/** The response uses the safe projection; telemetry retains diagnostics and cause. */
export class ArtifactDownloadStepError extends Error {
  readonly projection;

  constructor(
    phase: DownloadPhase,
    durationMs: number,
    cause: unknown,
    readonly diagnostics?: Readonly<{ packageId: string; version: string; method?: string; consumerTransport?: string }>,
  ) {
    super('Artifact download step failed', { cause });
    this.name = 'ArtifactDownloadStepError';
    this.projection = Object.freeze({
      kind: 'ArtifactDownloadStepError',
      phase,
      classification: isOwnedTimeout(cause, phase)
        ? 'timeout'
        : cause instanceof z.ZodError ? 'invalid-data' : 'operation-failed',
      durationMs,
    });
  }
}

/** Milliseconds on a monotonic clock, which a step's elapsed time is measured on. */
export type ArtifactDownloadStepClock = () => number;

const monotonicMillis: ArtifactDownloadStepClock = () => performance.now();

/** Runs one download step; a failure becomes its `ArtifactDownloadStepError`, timed on `now`. */
export async function runArtifactDownloadStep<T>(
  phase: DownloadPhase,
  operation: () => Promise<T>,
  diagnostics?: ArtifactDownloadStepError['diagnostics'],
  now: ArtifactDownloadStepClock = monotonicMillis,
): Promise<T> {
  const startedAt = now();
  try {
    return await operation();
  } catch (cause) {
    throw new ArtifactDownloadStepError(
      phase, Math.max(0, Math.round(now() - startedAt)), cause, diagnostics,
    );
  }
}
