import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { packageVersionSchema } from '@/modules/content/domain';

import {
  publicationAttemptReasonSchema,
} from './attempt';
import {
  packageReleaseIdSchema,
  publicationAttemptIdSchema,
  publicationFailureSchemaV1 as durablePublicationFailureSchemaV1,
  publicationPackageIdSchema,
} from './shared';
import {
  releasePublicationIdSchema,
} from './release-publication';

export const WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION = 1 as const;
export const WORKSHOP_PUBLICATION_STATUS_MAX_ATTEMPTS = 100;
export const WORKSHOP_PUBLICATION_OPERATIONS_MAX_PAGE_SIZE = 50;

const workshopPublicationFailureSchemaV1 = z.object({
  ...durablePublicationFailureSchemaV1.shape,
});

function canRetryInactivePublication(
  retryable: boolean,
  retryAvailableAt: string | null,
): boolean {
  return retryable && retryAvailableAt === null;
}

const publicationAttemptIdentityShapeV1 = {
  attemptId: publicationAttemptIdSchema,
  reason: publicationAttemptReasonSchema,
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
  retryAvailableAt: z.iso.datetime({ offset: true }).nullable().default(null),
} as const;

export const workshopPublicationStatusDataSchemaV1 = z.discriminatedUnion(
  'status',
  [
    z.object({
      ...publicationStatusIdentityShapeV1,
      status: z.literal('pending'),
      canRetry: z.boolean(),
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
      canRetry: z.boolean(),
      releaseId: z.null(),
    }),
    z.object({
      ...publicationStatusIdentityShapeV1,
      status: z.literal('succeeded'),
      canRetry: z.literal(false),
      retryAvailableAt: z.null(),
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
  if (publication.canRetry && publication.retryAvailableAt !== null) {
    context.addIssue({
      code: 'custom',
      path: ['retryAvailableAt'],
      message: 'Publication retry availability must match its lease horizon',
    });
  }
  if (
    publication.status === 'pending'
    && publication.canRetry !== canRetryInactivePublication(
      true,
      publication.retryAvailableAt,
    )
  ) {
    context.addIssue({
      code: 'custom',
      path: ['retryAvailableAt'],
      message: 'Inactive publication retry availability must match its Registry lease',
    });
  }
  if (publication.status === 'failed') {
    const latestAttempt = publication.attempts.at(-1);
    if (latestAttempt?.status !== 'failed') {
      context.addIssue({
        code: 'custom',
        path: ['attempts'],
        message: 'Failed publication must end with a failed attempt',
      });
    } else if (publication.canRetry !== canRetryInactivePublication(
      latestAttempt.failure.retryable,
      publication.retryAvailableAt,
    )) {
      context.addIssue({
        code: 'custom',
        path: ['retryAvailableAt'],
        message: 'Failed publication retry availability must match its failure and lease',
      });
    }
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

export const workshopPublicationOperationsCursorSchema = z.strictObject({
  updatedAt: z.iso.datetime({ offset: true }),
  releasePublicationId: releasePublicationIdSchema,
});

export const workshopPublicationOperationsQuerySchema = z.strictObject({
  packageType: z.enum(['all', 'dlc', 'mod']).default('all'),
  cursor: workshopPublicationOperationsCursorSchema.nullable().default(null),
  limit: z.number().int()
    .min(1)
    .max(WORKSHOP_PUBLICATION_OPERATIONS_MAX_PAGE_SIZE)
    .default(20),
});

const publicationOperationIdentityShape = {
  releasePublicationId: releasePublicationIdSchema,
  latestAttemptId: publicationAttemptIdSchema,
  packageId: publicationPackageIdSchema,
  packageType: z.enum(['dlc', 'mod']),
  version: packageVersionSchema,
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
  retryAvailableAt: z.iso.datetime({ offset: true }).nullable().default(null),
} as const;

export const workshopPublicationOperationSchema = z.discriminatedUnion('status', [
  z.strictObject({
    ...publicationOperationIdentityShape,
    status: z.literal('pending'),
    canRetry: z.boolean(),
    failure: z.null(),
  }),
  z.strictObject({
    ...publicationOperationIdentityShape,
    status: z.literal('running'),
    canRetry: z.boolean(),
    failure: z.null(),
  }),
  z.strictObject({
    ...publicationOperationIdentityShape,
    status: z.literal('failed'),
    canRetry: z.boolean(),
    failure: workshopPublicationFailureSchemaV1,
  }),
]).superRefine((operation, context) => {
  if (
    (operation.canRetry && operation.retryAvailableAt !== null)
    || (
      operation.status === 'pending'
      && operation.canRetry !== canRetryInactivePublication(
        true,
        operation.retryAvailableAt,
      )
    )
    || (
      operation.status === 'failed'
      && operation.canRetry !== canRetryInactivePublication(
        operation.failure.retryable,
        operation.retryAvailableAt,
      )
    )
  ) {
    context.addIssue({
      code: 'custom',
      path: ['retryAvailableAt'],
      message: 'Publication operation retry availability must match its failure and lease',
    });
  }
  if (!operation.packageId.startsWith(`${operation.packageType}:`)) {
    context.addIssue({
      code: 'custom',
      path: ['packageType'],
      message: 'Publication operation package type must match its package ID',
    });
  }
  if (Date.parse(operation.updatedAt) < Date.parse(operation.createdAt)) {
    context.addIssue({
      code: 'custom',
      path: ['updatedAt'],
      message: 'Publication operation update cannot predate creation',
    });
  }
});

export const workshopPublicationOperationsDataSchema = z.strictObject({
  items: z.array(workshopPublicationOperationSchema)
    .max(WORKSHOP_PUBLICATION_OPERATIONS_MAX_PAGE_SIZE),
  nextCursor: workshopPublicationOperationsCursorSchema.nullable(),
});

export const workshopPublicationOperationsResponseSchema = createEnvelopeSchema(
  WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
  workshopPublicationOperationsDataSchema,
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
    clientRequestId: z.uuidv7(),
  }),
);

export const workshopPublicationRetryReceiptSchemaV1 = z.strictObject({
  releasePublicationId: releasePublicationIdSchema,
  attemptId: publicationAttemptIdSchema,
  changed: z.boolean(),
});

export const workshopPublicationRetryResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
  workshopPublicationRetryReceiptSchemaV1,
);

export type WorkshopPublicationStatusDataV1 = z.infer<
  typeof workshopPublicationStatusDataSchemaV1
>;
export type WorkshopPublicationOperationsQuery = z.infer<
  typeof workshopPublicationOperationsQuerySchema
>;
export type WorkshopPublicationOperation = z.infer<
  typeof workshopPublicationOperationSchema
>;
export type WorkshopPublicationOperationsData = z.infer<
  typeof workshopPublicationOperationsDataSchema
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
export type WorkshopPublicationRetryReceiptV1 = z.infer<
  typeof workshopPublicationRetryReceiptSchemaV1
>;
