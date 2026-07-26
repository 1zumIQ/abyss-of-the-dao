export class WorkshopDymodVerificationError extends Error {
  readonly code = 'WORKSHOP_DYMOD_VERIFICATION_FAILED' as const;

  constructor(options?: ErrorOptions) {
    super('Workshop .dymod verification failed', options);
    this.name = 'WorkshopDymodVerificationError';
  }
}

export function workshopDymodVerificationFailure(
  cause?: unknown,
): WorkshopDymodVerificationError {
  return new WorkshopDymodVerificationError(
    cause === undefined ? undefined : { cause },
  );
}
