import { z } from 'zod';

/**
 * Immutable PackageRelease identity belongs to versioned package content.
 * Publication owns the workflow attempt identity that materializes it.
 */
export const packageReleaseIdSchema = z.uuidv7();
export const packageReleaseEnvironmentSchema = z.enum([
  'preview',
  'production',
]);

export type PackageReleaseId = z.infer<typeof packageReleaseIdSchema>;
export type PackageReleaseEnvironment = z.infer<
  typeof packageReleaseEnvironmentSchema
>;
