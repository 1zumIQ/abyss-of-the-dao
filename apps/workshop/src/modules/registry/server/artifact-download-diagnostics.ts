import 'server-only';

import { z } from 'zod';

export class ArtifactRedisTimeoutError extends Error {
  constructor() {
    super('Artifact Redis operation timed out');
    this.name = 'ArtifactRedisTimeoutError';
  }
}

type DownloadPhase = 'limiter' | 'file-check' | 'signing' | 'counting';

/** Carries only owner-defined diagnostics; the original error stays local. */
export class ArtifactDownloadStepError extends Error {
  readonly projection;

  constructor(phase: DownloadPhase, durationMs: number, cause: unknown) {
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
): Promise<T> {
  const startedAt = performance.now();
  try {
    return await operation();
  } catch (cause) {
    throw new ArtifactDownloadStepError(
      phase, Math.max(0, Math.round(performance.now() - startedAt)), cause,
    );
  }
}
