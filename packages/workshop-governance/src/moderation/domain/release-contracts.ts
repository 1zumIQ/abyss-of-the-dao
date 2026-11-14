import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import { workshopProfileIdSchema } from '@daoyuan/workshop-governance/identity/domain';

import {
  workshopModerationMutationIdSchema,
  workshopModerationPackageRecordIdSchema,
  workshopModerationReasonSchema,
  workshopPackageAvailabilityRevisionSchema,
  workshopPackageAvailabilityUpdatedAtSchema,
} from './contracts';

/** Independent wire lineages. Each starts at V1 and evolves separately. */
const WorkshopReleaseYankCommandSchemaVersion = 1 as const;
const WorkshopReleaseRestoreCommandSchemaVersion = 1 as const;
const WorkshopReleaseModerationHttpSchemaVersion = 1 as const;
const WorkshopReleaseModerationAuditSchemaVersion = 1 as const;

export const workshopModerationReleaseIdSchema = z.uuidv7();
export const workshopPackageReleaseAvailabilitySchema = z.enum([
  'available',
  'yanked',
]);
export const workshopPackageReleasePublishedAtSchema = z.iso.datetime({
  offset: true,
});

const releaseCommandDataShape = {
  mutationId: workshopModerationMutationIdSchema,
  packageRecordId: workshopModerationPackageRecordIdSchema,
  releaseId: workshopModerationReleaseIdSchema,
  expectedAvailabilityRevision: workshopPackageAvailabilityRevisionSchema,
  expectedAvailabilityUpdatedAt: workshopPackageAvailabilityUpdatedAtSchema,
  reason: workshopModerationReasonSchema,
} as const;

const yankWorkshopPackageReleaseCommandDataSchemaV1 = z.object({
  ...releaseCommandDataShape,
  expectedAvailability: z.literal('available'),
});

const restoreWorkshopPackageReleaseCommandDataSchemaV1 = z.object({
  ...releaseCommandDataShape,
  expectedAvailability: z.literal('yanked'),
});

export const yankWorkshopPackageReleaseCommandCodec =
  createSingleVersionEnvelopeCodec({
    schemaVersion: WorkshopReleaseYankCommandSchemaVersion,
    dataSchema: yankWorkshopPackageReleaseCommandDataSchemaV1,
  });
export const yankWorkshopPackageReleaseCommandSchemaV1 = yankWorkshopPackageReleaseCommandCodec.currentSchema;

export const restoreWorkshopPackageReleaseCommandCodec =
  createSingleVersionEnvelopeCodec({
    schemaVersion: WorkshopReleaseRestoreCommandSchemaVersion,
    dataSchema: restoreWorkshopPackageReleaseCommandDataSchemaV1,
  });
export const restoreWorkshopPackageReleaseCommandSchemaV1 = restoreWorkshopPackageReleaseCommandCodec.currentSchema;

type ReleaseAvailabilityProjection = Readonly<{
  publishedAt: string;
  availability: 'available' | 'yanked';
  availabilityRevision: number;
  availabilityUpdatedAt: string;
  yankedAt: string | null;
}>;

type ReleaseAvailabilityAuditProjection = Omit<
  ReleaseAvailabilityProjection,
  'publishedAt'
>;

type ReleaseAvailabilityIssue = Readonly<{
  path: PropertyKey[];
  message: string;
}>;

function representsSameInstant(left: string, right: string): boolean {
  return Date.parse(left) === Date.parse(right);
}

function collectReleaseAvailabilityIssues(
  state: ReleaseAvailabilityProjection,
): readonly ReleaseAvailabilityIssue[] {
  const issues = collectReleaseAvailabilityAuditIssues(state);
  if (Date.parse(state.availabilityUpdatedAt) < Date.parse(state.publishedAt)) {
    return [...issues, {
      path: ['availabilityUpdatedAt'],
      message: 'Release availability time cannot predate publication',
    }];
  }
  return issues;
}

function collectReleaseAvailabilityAuditIssues(
  state: ReleaseAvailabilityAuditProjection,
): readonly ReleaseAvailabilityIssue[] {
  const issues: ReleaseAvailabilityIssue[] = [];
  const yanked = state.availability === 'yanked';
  if (yanked !== (state.yankedAt !== null)) {
    issues.push({
      path: ['availability'],
      message: 'Release availability and yank state must agree',
    });
  }
  if ((state.availabilityRevision % 2 === 0) !== !yanked) {
    issues.push({
      path: ['availabilityRevision'],
      message: 'Available release revisions must be even and yanked revisions odd',
    });
  }
  if (
    state.yankedAt !== null
    && !representsSameInstant(state.yankedAt, state.availabilityUpdatedAt)
  ) {
    issues.push({
      path: ['yankedAt'],
      message: 'Release yank time must match its availability transition',
    });
  }
  return issues;
}

function addIssues(
  context: z.core.$RefinementCtx<unknown>,
  issues: readonly ReleaseAvailabilityIssue[],
): void {
  for (const issue of issues) {
    context.addIssue({ code: 'custom', ...issue });
  }
}

const releaseStateShape = {
  packageRecordId: workshopModerationPackageRecordIdSchema,
  packageId: packageIdSchemaV1,
  releaseId: workshopModerationReleaseIdSchema,
  version: packageVersionSchema,
  publishedAt: workshopPackageReleasePublishedAtSchema,
  availability: workshopPackageReleaseAvailabilitySchema,
  availabilityRevision: workshopPackageAvailabilityRevisionSchema,
  availabilityUpdatedAt: workshopPackageAvailabilityUpdatedAtSchema,
  yankedAt: z.iso.datetime({ offset: true }).nullable(),
} as const;

export const workshopPackageReleaseModerationStateSchemaV1 = z.object({
  ...releaseStateShape,
  yankedByProfileId: workshopProfileIdSchema.nullable(),
}).superRefine((state, context) => {
  addIssues(context, collectReleaseAvailabilityIssues(state));
  if (
    (state.availability === 'yanked')
    !== (state.yankedByProfileId !== null)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['yankedByProfileId'],
      message: 'Release availability and yank actor must agree',
    });
  }
});

export const workshopPackageReleaseModerationMutationSchemaV1 = z.object({
  mutationId: workshopModerationMutationIdSchema,
  changed: z.boolean(),
  state: workshopPackageReleaseModerationStateSchemaV1,
});

const workshopPackageReleaseModerationHttpStateSchemaV1 = z.object(
  releaseStateShape,
).superRefine((state, context) => {
  addIssues(context, collectReleaseAvailabilityIssues(state));
});

const workshopPackageReleaseModerationHttpMutationSchemaV1 = z.object({
  mutationId: workshopModerationMutationIdSchema,
  changed: z.boolean(),
  state: workshopPackageReleaseModerationHttpStateSchemaV1,
});

export const workshopPackageReleaseModerationHttpResponseCodec =
  createSingleVersionEnvelopeCodec({
    schemaVersion: WorkshopReleaseModerationHttpSchemaVersion,
    dataSchema: workshopPackageReleaseModerationHttpMutationSchemaV1,
  });

export function projectWorkshopPackageReleaseModerationHttpMutation(
  mutation: WorkshopPackageReleaseModerationMutationV1,
): WorkshopPackageReleaseModerationHttpMutationV1 {
  return workshopPackageReleaseModerationHttpMutationSchemaV1.parse({
    mutationId: mutation.mutationId,
    changed: mutation.changed,
    state: {
      packageRecordId: mutation.state.packageRecordId,
      packageId: mutation.state.packageId,
      releaseId: mutation.state.releaseId,
      version: mutation.state.version,
      publishedAt: mutation.state.publishedAt,
      availability: mutation.state.availability,
      availabilityRevision: mutation.state.availabilityRevision,
      availabilityUpdatedAt: mutation.state.availabilityUpdatedAt,
      yankedAt: mutation.state.yankedAt,
    },
  });
}

const workshopPackageReleaseModerationAuditStateSchemaV1 = z.object({
  availability: workshopPackageReleaseAvailabilitySchema,
  availabilityRevision: workshopPackageAvailabilityRevisionSchema,
  availabilityUpdatedAt: workshopPackageAvailabilityUpdatedAtSchema,
  yankedAt: z.iso.datetime({ offset: true }).nullable(),
  yankedByProfileId: workshopProfileIdSchema.nullable(),
}).superRefine((state, context) => {
  addIssues(context, collectReleaseAvailabilityAuditIssues(state));
  if (
    (state.availability === 'yanked')
    !== (state.yankedByProfileId !== null)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['yankedByProfileId'],
      message: 'Release audit availability and yank actor must agree',
    });
  }
});

export const workshopPackageReleaseModerationAuditDataSchemaV1 = z.object({
  mutationId: workshopModerationMutationIdSchema,
  action: z.enum(['yank', 'restore']),
  actor: z.object({
    profileId: workshopProfileIdSchema,
  }),
  target: z.object({
    packageRecordId: workshopModerationPackageRecordIdSchema,
    packageId: packageIdSchemaV1,
    releaseId: workshopModerationReleaseIdSchema,
    version: packageVersionSchema,
  }),
  before: workshopPackageReleaseModerationAuditStateSchemaV1,
  after: workshopPackageReleaseModerationAuditStateSchemaV1,
  reason: workshopModerationReasonSchema,
}).superRefine((data, context) => {
  const expectedBefore = data.action === 'yank' ? 'available' : 'yanked';
  const expectedAfter = data.action === 'yank' ? 'yanked' : 'available';
  if (
    data.before.availability !== expectedBefore
    || data.after.availability !== expectedAfter
  ) {
    context.addIssue({
      code: 'custom',
      path: ['action'],
      message: 'Release moderation direction must match its availability transition',
    });
  }

  if (data.before.availabilityRevision === Number.MAX_SAFE_INTEGER) {
    context.addIssue({
      code: 'custom',
      path: ['before', 'availabilityRevision'],
      message: 'Release availability revision has no safe successor',
    });
  } else if (
    data.after.availabilityRevision !== data.before.availabilityRevision + 1
  ) {
    context.addIssue({
      code: 'custom',
      path: ['after', 'availabilityRevision'],
      message: 'Release availability revision must advance exactly once',
    });
  }

  if (
    Date.parse(data.after.availabilityUpdatedAt)
    <= Date.parse(data.before.availabilityUpdatedAt)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['after', 'availabilityUpdatedAt'],
      message: 'Release availability transition time must strictly advance',
    });
  }

  if (
    data.action === 'yank'
    && data.after.yankedByProfileId !== data.actor.profileId
  ) {
    context.addIssue({
      code: 'custom',
      path: ['after', 'yankedByProfileId'],
      message: 'Release yank audit actor must own the resulting yank state',
    });
  }
});

export const workshopPackageReleaseModerationAuditCodec =
  createSingleVersionEnvelopeCodec({
    schemaVersion: WorkshopReleaseModerationAuditSchemaVersion,
    dataSchema: workshopPackageReleaseModerationAuditDataSchemaV1,
  });

export const workshopReleaseModerationErrorCodeSchema = z.enum([
  'RELEASE_NOT_FOUND',
  'RELEASE_STATE_CONFLICT',
  'MUTATION_ID_CONFLICT',
  'RELEASE_MODERATION_DATA_INTEGRITY_FAILED',
]);

export type YankWorkshopPackageReleaseCommandDataV1 = z.infer<
  typeof yankWorkshopPackageReleaseCommandDataSchemaV1
>;
export type RestoreWorkshopPackageReleaseCommandDataV1 = z.infer<
  typeof restoreWorkshopPackageReleaseCommandDataSchemaV1
>;
export type WorkshopPackageReleaseModerationStateV1 = z.infer<
  typeof workshopPackageReleaseModerationStateSchemaV1
>;
export type WorkshopPackageReleaseModerationMutationV1 = z.infer<
  typeof workshopPackageReleaseModerationMutationSchemaV1
>;
export type WorkshopPackageReleaseModerationHttpMutationV1 = z.infer<
  typeof workshopPackageReleaseModerationHttpMutationSchemaV1
>;
export type WorkshopPackageReleaseModerationAuditDataV1 = z.infer<
  typeof workshopPackageReleaseModerationAuditDataSchemaV1
>;
export type WorkshopReleaseModerationErrorCode = z.infer<
  typeof workshopReleaseModerationErrorCodeSchema
>;

export class WorkshopReleaseModerationError extends Error {
  constructor(
    readonly code: WorkshopReleaseModerationErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'WorkshopReleaseModerationError';
  }
}
