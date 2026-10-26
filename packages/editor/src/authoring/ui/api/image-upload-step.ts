'use client';

export type ImageUploadStep = 'begin_image_upload' | 'normalize_image_upload' | 'attach_image_upload';

const failedUploadSteps = new WeakMap<object, ImageUploadStep>();

/** The upload request that rejected an image action, so its diagnostics name it. */
export function imageUploadFailureStep(error: unknown): ImageUploadStep | null {
  return typeof error === 'object' && error !== null ? failedUploadSteps.get(error) ?? null : null;
}

/** Runs one upload request and remembers it as the failed step of the first error it throws. */
export async function recordImageUploadFailureStep<Value>(
  step: ImageUploadStep,
  run: () => Promise<Value>,
): Promise<Value> {
  try {
    return await run();
  } catch (error) {
    if (typeof error === 'object' && error !== null && !failedUploadSteps.has(error)) failedUploadSteps.set(error, step);
    throw error;
  }
}
