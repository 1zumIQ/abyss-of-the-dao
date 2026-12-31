import * as z from 'zod';

/**
 * Immutable PackageRelease identity belongs to versioned package content.
 * Publication owns the workflow attempt identity that materializes it.
 */
export const packageReleaseIdSchema = z.uuidv7();
export const packageReleaseEnvironmentSchema = z.enum([
  'preview',
  'production',
]);

/** The deployed environment that owns a release and everything it was built from. */
export type PackageReleaseEnvironment = z.infer<typeof packageReleaseEnvironmentSchema>;
