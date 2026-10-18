import { z } from 'zod';

/**
 * ReleasePublication identity and lifecycle belong to publication. Review,
 * authoring, and HTTP adapters may project them, but must not redefine them.
 */
export const releasePublicationIdSchema = z.uuidv7();

export const releasePublicationStatusSchema = z.enum([
  'pending',
  'running',
  'failed',
  'succeeded',
]);

export type ReleasePublicationId = z.infer<typeof releasePublicationIdSchema>;
export type ReleasePublicationStatus = z.infer<typeof releasePublicationStatusSchema>;
