import { z } from 'zod';

import {
  packageReleaseIdSchema,
  publicationAttemptIdSchema,
  publicationAttemptReasonSchema,
  publicationFailureSchemaV1,
  publicationPackageIdSchema,
  releasePublicationStatusSchema,
} from '@/modules/publication/domain';
import { packageVersionSchema } from '@/modules/content/domain';
import { releasePublicationIdSchema } from '@/modules/review/domain';

export const reviewPublicationAttemptViewSchema = z.strictObject({
  attemptId: publicationAttemptIdSchema,
  reason: publicationAttemptReasonSchema,
  status: releasePublicationStatusSchema,
  createdAt: z.iso.datetime({ offset: true }),
  startedAt: z.iso.datetime({ offset: true }).nullable(),
  finishedAt: z.iso.datetime({ offset: true }).nullable(),
  failure: publicationFailureSchemaV1.nullable(),
});

export const reviewPublicationViewSchema = z.strictObject({
  releasePublicationId: releasePublicationIdSchema,
  packageId: publicationPackageIdSchema,
  version: packageVersionSchema,
  status: releasePublicationStatusSchema,
  canRetry: z.boolean(),
  releaseId: packageReleaseIdSchema.nullable(),
  attemptCount: z.number().int().nonnegative().safe(),
  attempts: z.array(reviewPublicationAttemptViewSchema).max(100),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
}).superRefine((publication, context) => {
  if (publication.attemptCount < publication.attempts.length) {
    context.addIssue({
      code: 'custom',
      path: ['attemptCount'],
      message: 'Publication attempt count cannot be smaller than the visible history',
    });
  }
  if (publication.status === 'succeeded' && publication.releaseId === null) {
    context.addIssue({
      code: 'custom',
      path: ['releaseId'],
      message: 'A successful publication must identify its immutable release',
    });
  }
  if (publication.status !== 'succeeded' && publication.releaseId !== null) {
    context.addIssue({
      code: 'custom',
      path: ['releaseId'],
      message: 'An unfinished publication cannot expose a release identity',
    });
  }
});

export type ReviewPublicationView = z.infer<typeof reviewPublicationViewSchema>;
