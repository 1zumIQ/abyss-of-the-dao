export type WorkshopDymodVerificationStage =
  | 'registry-snapshot'
  | 'artifacts';

export class WorkshopDymodVerificationError extends Error {
  readonly code = 'WORKSHOP_DYMOD_VERIFICATION_FAILED' as const;

  constructor(
    readonly stage: WorkshopDymodVerificationStage = 'artifacts',
    options?: ErrorOptions,
  ) {
    super('Workshop .dymod verification failed', options);
    this.name = 'WorkshopDymodVerificationError';
  }
}

export function workshopDymodVerificationFailure(
  cause?: unknown,
  stage: WorkshopDymodVerificationStage = 'artifacts',
): WorkshopDymodVerificationError {
  return new WorkshopDymodVerificationError(
    stage,
    cause === undefined ? undefined : { cause },
  );
}
