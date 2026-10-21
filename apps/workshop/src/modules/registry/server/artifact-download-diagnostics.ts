import 'server-only';

import { z } from 'zod';

import { ArtifactRedisTimeoutError } from './artifact-redis-deadline';

type DownloadPhase = 'limiter' | 'file-check' | 'signing' | 'counting';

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
      classification: cause instanceof ArtifactRedisTimeoutError
        ? 'timeout'
        : cause instanceof z.ZodError ? 'invalid-data' : 'operation-failed',
      durationMs,
    });
  }
}

export async function runArtifactDownloadStep<T>(
  phase: DownloadPhase,
  operation: () => Promise<T>,
  diagnostics?: ArtifactDownloadStepError['diagnostics'],
): Promise<T> {
  const startedAt = performance.now();
  try {
    return await operation();
  } catch (cause) {
    throw new ArtifactDownloadStepError(
      phase, Math.max(0, Math.round(performance.now() - startedAt)), cause, diagnostics,
    );
  }
}
