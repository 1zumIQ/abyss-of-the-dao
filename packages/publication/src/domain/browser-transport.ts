import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { WORKSHOP_PACKAGE_TYPES, workshopPackageTypeOf } from '@daoyuan/content/workshop-identity';
import { packageTypeSchemaV1, packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import {
  packageReleaseIdSchema,
} from '@daoyuan/domain/mod-content/release-identity';

import {
  publicationAttemptReasonSchema,
} from './attempt';
import {
  publicationAttemptIdSchema,
  publicationFailureSchemaV1 as durablePublicationFailureSchemaV1,
} from './shared';
import {
  releasePublicationIdSchema,
} from './release-publication';

export const WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION = 1 as const;
export const WORKSHOP_PUBLICATION_STATUS_MAX_ATTEMPTS = 100;
const WORKSHOP_PUBLICATION_OPERATIONS_MAX_PAGE_SIZE = 50;

const workshopPublicationFailureSchemaV1 = z.object({
  ...durablePublicationFailureSchemaV1.shape,
});

const publicationAttemptIdentityShapeV1 = {
  attemptId: publicationAttemptIdSchema,
  reason: publicationAttemptReasonSchema,
  createdAt: z.iso.datetime({ offset: true }),
} as const;

const workshopPublicationAttemptSummarySchemaV1 = z.discriminatedUnion(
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
  packageId: packageIdSchemaV1,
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
      canRetry: z.literal(false),
      releaseId: z.null(),
    }),
    z.object({
      ...publicationStatusIdentityShapeV1,
      status: z.literal('running'),
      canRetry: z.literal(false),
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
  if (publication.status === 'failed') {
    const latestAttempt = publication.attempts.at(-1);
    if (latestAttempt?.status !== 'failed') {
      context.addIssue({
        code: 'custom',
        path: ['attempts'],
        message: 'Failed publication must end with a failed attempt',
      });
    } else if (publication.canRetry !== latestAttempt.failure.retryable) {
      context.addIssue({
        code: 'custom',
        path: ['canRetry'],
        message: 'Failed publication retry availability must match its failure',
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
  packageType: z.enum(['all', ...WORKSHOP_PACKAGE_TYPES]).default('all'),
  cursor: workshopPublicationOperationsCursorSchema.nullable().default(null),
  limit: z.number().int()
    .min(1)
    .max(WORKSHOP_PUBLICATION_OPERATIONS_MAX_PAGE_SIZE)
    .default(20),
});

const publicationOperationIdentityShape = {
  releasePublicationId: releasePublicationIdSchema,
  latestAttemptId: publicationAttemptIdSchema,
  packageId: packageIdSchemaV1,
  packageType: packageTypeSchemaV1,
  version: packageVersionSchema,
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
} as const;

export const workshopPublicationOperationSchema = z.discriminatedUnion('status', [
  z.strictObject({
    ...publicationOperationIdentityShape,
    status: z.literal('pending'),
    canRetry: z.literal(false),
    failure: z.null(),
  }),
  z.strictObject({
    ...publicationOperationIdentityShape,
    status: z.literal('running'),
    canRetry: z.literal(false),
    failure: z.null(),
  }),
  z.strictObject({
    ...publicationOperationIdentityShape,
    status: z.literal('failed'),
    canRetry: z.boolean(),
    failure: workshopPublicationFailureSchemaV1,
  }),
]).superRefine((operation, context) => {
  if (operation.status === 'failed' && operation.canRetry !== operation.failure.retryable) {
    context.addIssue({
      code: 'custom',
      path: ['canRetry'],
      message: 'Publication operation retry availability must match its failure',
    });
  }
  if (workshopPackageTypeOf(operation.packageId) !== operation.packageType) {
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
    /**
     * Recovers from this terminal (non-retryable) failed attempt. A server
     * that predates the field strips it and keeps refusing the retry.
     */
    terminalAttemptId: publicationAttemptIdSchema.optional(),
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
export type WorkshopPublicationOperationsData = z.infer<
  typeof workshopPublicationOperationsDataSchema
>;
