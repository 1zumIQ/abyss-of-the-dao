'use client';
import * as Effect from 'effect/Effect';

export type ImageUploadStep = 'begin_image_upload' | 'normalize_image_upload' | 'attach_image_upload';

const failedUploadSteps = new WeakMap<object, ImageUploadStep>();

/** The upload request that rejected an image action, so its diagnostics name it. */
export function imageUploadFailureStep(error: unknown): ImageUploadStep | null {
  return typeof error === 'object' && error !== null ? failedUploadSteps.get(error) ?? null : null;
}

/** Runs one upload request and remembers it as the failed step of the first error it fails with. */
export function recordImageUploadFailureStep<Value, Failure>(
  step: ImageUploadStep,
  run: Effect.Effect<Value, Failure>,
): Effect.Effect<Value, Failure> {
  return run.pipe(Effect.tapError((error) => Effect.sync(() => {
    if (typeof error === 'object' && error !== null && !failedUploadSteps.has(error)) failedUploadSteps.set(error, step);
  })));
}
