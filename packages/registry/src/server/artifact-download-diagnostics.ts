import 'server-only';

import * as Effect from 'effect/Effect';

import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { runPromise } from '@daoyuan/effect-kit/run';
import { projectWorkshopError } from '@daoyuan/workshop-observability/failure';
import { readWorkshopFailurePhase } from '@daoyuan/workshop-observability/server/failure-phase';

type DownloadPhase = 'limiter' | 'file-check' | 'signing' | 'counting';

/** The response uses the safe projection; telemetry retains diagnostics and cause. */
export class ArtifactDownloadStepError extends Error {
  readonly _tag = 'ArtifactDownloadStepError';
  readonly projection;

  constructor(
    phase: DownloadPhase,
    durationMs: number,
    cause: unknown,
    readonly diagnostics?: Readonly<{ packageId: string; version: string; method?: string; consumerTransport?: string }>,
  ) {
    super('Artifact download step failed', { cause });
    this.name = 'ArtifactDownloadStepError';
    const { reason } = projectWorkshopError(cause);
    this.projection = Object.freeze({
      kind: this._tag,
      ...(reason === undefined ? {} : { reason }),
      ...readWorkshopFailurePhase(cause),
      phase,
      durationMs,
    });
  }
}

/** Milliseconds on a monotonic clock, which a step's elapsed time is measured on. */
export type ArtifactDownloadStepClock = () => number;

const monotonicMillis: ArtifactDownloadStepClock = () => performance.now();

/** Runs one download step; a failure becomes its `ArtifactDownloadStepError`, timed on `now`. */
export function artifactDownloadStep<T>(
  phase: DownloadPhase,
  operation: Effect.Effect<T, unknown>,
  diagnostics?: ArtifactDownloadStepError['diagnostics'],
  now: ArtifactDownloadStepClock = monotonicMillis,
): Effect.Effect<T, ArtifactDownloadStepError> {
  return Effect.suspend(() => {
    const startedAt = now();
    return operation.pipe(
      failWithRecordedDefects,
      Effect.mapError((cause) => new ArtifactDownloadStepError(
        phase, Math.max(0, Math.round(now() - startedAt)), cause, diagnostics,
      )),
    );
  });
}

/** {@link artifactDownloadStep} for a Promise operation, as the Workshop route calls it. */
export function runArtifactDownloadStep<T>(
  phase: DownloadPhase,
  operation: () => Promise<T>,
  diagnostics?: ArtifactDownloadStepError['diagnostics'],
  now: ArtifactDownloadStepClock = monotonicMillis,
): Promise<T> {
  return runPromise(artifactDownloadStep(
    phase,
    Effect.tryPromise({ try: operation, catch: (cause) => cause }),
    diagnostics,
    now,
  ));
}
