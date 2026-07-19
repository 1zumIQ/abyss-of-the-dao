import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  packageReleaseIdSchema,
  publicationAttemptIdSchema,
  publicationAttemptReasonSchema,
  publicationFailureSchemaV1 as durablePublicationFailureSchemaV1,
  publicationPackageIdSchema,
} from '@/modules/publication/domain';
import { packageVersionSchema } from '@/modules/content/domain';
import { releasePublicationIdSchema } from '@/modules/review/domain';

export const WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION = 1 as const;
export const WORKSHOP_PUBLICATION_STATUS_MAX_ATTEMPTS = 100;

const workshopPublicationFailureSchemaV1 = z.object({
  ...durablePublicationFailureSchemaV1.shape,
});

const publicationAttemptIdentityShapeV1 = {
  attemptId: publicationAttemptIdSchema,
  reason: publicationAttemptReasonSchema,
  initiatedByProfileId: z.uuidv7(),
  createdAt: z.iso.datetime({ offset: true }),
} as const;

export const workshopPublicationAttemptSummarySchemaV1 = z.discriminatedUnion(
  'status',
  [
    z.object({
      ...publicationAttemptIdentityShapeV1,
      status: z.literal('pending'),
      startedAt: z.null(),
      finishedAt: z.null(),
      failure: z.null(),
    }),
    z.object({
      ...publicationAttemptIdentityShapeV1,
      status: z.literal('running'),
      startedAt: z.iso.datetime({ offset: true }),
      finishedAt: z.null(),
      failure: z.null(),
    }),
    z.object({
      ...publicationAttemptIdentityShapeV1,
      status: z.literal('failed'),
      startedAt: z.iso.datetime({ offset: true }).nullable(),
      finishedAt: z.iso.datetime({ offset: true }),
      failure: workshopPublicationFailureSchemaV1,
    }),
    z.object({
      ...publicationAttemptIdentityShapeV1,
      status: z.literal('succeeded'),
      startedAt: z.iso.datetime({ offset: true }),
      finishedAt: z.iso.datetime({ offset: true }),
      failure: z.null(),
    }),
  ],
).superRefine((attempt, context) => {
  const createdAt = Date.parse(attempt.createdAt);
  const startedAt = attempt.startedAt === null
    ? null
    : Date.parse(attempt.startedAt);
  const finishedAt = attempt.finishedAt === null
    ? null
    : Date.parse(attempt.finishedAt);
  if (startedAt !== null && startedAt < createdAt) {
    context.addIssue({
      code: 'custom',
      path: ['startedAt'],
      message: 'A publication attempt cannot start before it is created',
    });
  }
  if (finishedAt !== null && finishedAt < (startedAt ?? createdAt)) {
    context.addIssue({
      code: 'custom',
      path: ['finishedAt'],
      message: 'A publication attempt cannot finish before it starts',
    });
  }
});

const publicationStatusIdentityShapeV1 = {
  releasePublicationId: releasePublicationIdSchema,
  packageId: publicationPackageIdSchema,
  version: packageVersionSchema,
  attemptCount: z.number().int().nonnegative().safe(),
  attempts: z.array(workshopPublicationAttemptSummarySchemaV1)
    .max(WORKSHOP_PUBLICATION_STATUS_MAX_ATTEMPTS),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
} as const;

export const workshopPublicationStatusDataSchemaV1 = z.discriminatedUnion(
  'status',
  [
    z.object({
      ...publicationStatusIdentityShapeV1,
      status: z.literal('pending'),
      canRetry: z.literal(true),
      releaseId: z.null(),
    }),
    z.object({
      ...publicationStatusIdentityShapeV1,
      status: z.literal('running'),
      /** True only when the database-clock execution lease has expired. */
      canRetry: z.boolean(),
      releaseId: z.null(),
    }),
    z.object({
      ...publicationStatusIdentityShapeV1,
      status: z.literal('failed'),
      canRetry: z.literal(true),
      releaseId: z.null(),
    }),
    z.object({
      ...publicationStatusIdentityShapeV1,
      status: z.literal('succeeded'),
      canRetry: z.literal(false),
      releaseId: packageReleaseIdSchema,
    }),
  ],
).superRefine((publication, context) => {
  if (publication.attemptCount < publication.attempts.length) {
    context.addIssue({
      code: 'custom',
      path: ['attemptCount'],
      message: 'Publication attempt count cannot be smaller than its projection',
    });
  }
  if (Date.parse(publication.updatedAt) < Date.parse(publication.createdAt)) {
    context.addIssue({
      code: 'custom',
      path: ['updatedAt'],
      message: 'Publication update cannot predate creation',
    });
  }
  const seen = new Set<string>();
  publication.attempts.forEach((attempt, index) => {
    if (seen.has(attempt.attemptId)) {
      context.addIssue({
        code: 'custom',
        path: ['attempts', index, 'attemptId'],
        message: 'Publication attempt summaries must be unique',
      });
    }
    seen.add(attempt.attemptId);
    const previous = publication.attempts[index - 1];
    const previousCreatedAt = previous ? Date.parse(previous.createdAt) : null;
    const attemptCreatedAt = Date.parse(attempt.createdAt);
    if (
      previous
      && previousCreatedAt !== null
      && (
        previousCreatedAt > attemptCreatedAt
        || (
          previousCreatedAt === attemptCreatedAt
          && previous.attemptId >= attempt.attemptId
        )
      )
    ) {
      context.addIssue({
        code: 'custom',
        path: ['attempts', index],
        message: 'Publication attempts must use canonical chronological order',
      });
    }
  });
});

export const workshopPublicationStatusResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
  workshopPublicationStatusDataSchemaV1,
);

export const getWorkshopPublicationStatusCommandSchemaV1 = createEnvelopeSchema(
  WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
  z.object({
    releasePublicationId: releasePublicationIdSchema,
  }),
);

export const retryWorkshopPublicationCommandSchemaV1 = createEnvelopeSchema(
  WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
  z.object({
    releasePublicationId: releasePublicationIdSchema,
    clientRequestId: z.uuidv7(),
  }),
);

export const workshopPublicationRetryMutationSchemaV1 = z.strictObject({
  value: workshopPublicationStatusDataSchemaV1,
  changed: z.boolean(),
});

export type WorkshopPublicationStatusDataV1 = z.infer<
  typeof workshopPublicationStatusDataSchemaV1
>;
export type GetWorkshopPublicationStatusCommandV1 = z.infer<
  typeof getWorkshopPublicationStatusCommandSchemaV1
>;
export type GetWorkshopPublicationStatusInputV1 =
  GetWorkshopPublicationStatusCommandV1['data'];
export type RetryWorkshopPublicationCommandV1 = z.infer<
  typeof retryWorkshopPublicationCommandSchemaV1
>;
export type RetryWorkshopPublicationInputV1 =
  RetryWorkshopPublicationCommandV1['data'];
