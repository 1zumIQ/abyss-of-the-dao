import {
  createEnvelopeSchema,
  createSingleVersionEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { workshopNormalizedLabelSchema } from '@daoyuan/domain/dymod/content-text';
import { normalizedTextSchema } from '@daoyuan/schema/text';
import { publisherIdSchema } from '@daoyuan/domain/mod-content/manifest';

import {
  workshopProfileStatusSchema,
  workshopRoleGrantIdSchema,
  workshopRoleSchema,
  workshopSecurityAuditEventIdSchema,
} from './contracts';

export const WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION = 1 as const;
const WORKSHOP_ADMIN_REASON_MAX_CHARS = 2_000;
const WORKSHOP_ADMIN_LIST_MAX_ITEMS = 100;
const WORKSHOP_ADMIN_HISTORY_MAX_ITEMS = 100;

const workshopPublisherSecurityRevisionSchemaV1 =
  z.number().int().nonnegative().safe();

export const WORKSHOP_PUBLISHER_STATUS_AUDIT_EVENT_TYPE =
  'workshop.publisher_status_changed' as const;
export const WORKSHOP_PUBLISHER_ROLE_GRANTED_AUDIT_EVENT_TYPE =
  'workshop.publisher_role_granted' as const;
export const WORKSHOP_PUBLISHER_ROLE_REVOKED_AUDIT_EVENT_TYPE =
  'workshop.publisher_role_revoked' as const;
export const WORKSHOP_OPERATOR_ROLE_GRANT_REASON =
  'Privileged CLI role grant' as const;

const workshopAdminReasonSchema = workshopNormalizedLabelSchema
  .max(WORKSHOP_ADMIN_REASON_MAX_CHARS);

const canonicalRoleOrder = Object.freeze({
  moderator: 0,
  admin: 1,
} satisfies Record<z.infer<typeof workshopRoleSchema>, number>);

const canonicalRolesSchema = z.array(workshopRoleSchema).max(2)
  .superRefine((roles, context) => {
    if (new Set(roles).size !== roles.length) {
      context.addIssue({
        code: 'custom',
        message: 'Workshop roles must be unique',
      });
    }
    if (roles.some((role, index) => (
      canonicalRoleOrder[role] < canonicalRoleOrder[roles[index - 1]!]
    ))) {
      context.addIssue({
        code: 'custom',
        message: 'Workshop roles must use canonical order',
      });
    }
  });

const workshopPublisherSecurityStateSchemaV1 = z.object({
  securityRevision: workshopPublisherSecurityRevisionSchemaV1,
  status: workshopProfileStatusSchema,
  roles: canonicalRolesSchema,
});

const publisherTargetShape = {
  mutationId: workshopSecurityAuditEventIdSchema,
  publisherId: publisherIdSchema,
  expectedSecurityRevision: workshopPublisherSecurityRevisionSchemaV1,
  reason: workshopAdminReasonSchema,
} as const;

const setPublisherStatusDataSchemaV1 = z.object({
  ...publisherTargetShape,
  expectedStatus: workshopProfileStatusSchema,
  status: workshopProfileStatusSchema,
}).refine(({ expectedStatus, status }) => expectedStatus !== status, {
  path: ['status'],
  message: 'Publisher status mutation must change the expected status',
});

export const setWorkshopPublisherStatusCommandSchemaV1 = createEnvelopeSchema(
  WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
  setPublisherStatusDataSchemaV1,
);

const grantPublisherRoleDataSchemaV1 = z.object({
  ...publisherTargetShape,
  action: z.literal('grant'),
  role: workshopRoleSchema,
  expectedAssigned: z.literal(false),
});

export const grantWorkshopPublisherRoleCommandSchemaV1 = createEnvelopeSchema(
  WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
  grantPublisherRoleDataSchemaV1,
);

const revokePublisherRoleDataSchemaV1 = z.object({
  ...publisherTargetShape,
  action: z.literal('revoke'),
  role: workshopRoleSchema,
  expectedAssigned: z.literal(true),
});

export const revokeWorkshopPublisherRoleCommandSchemaV1 = createEnvelopeSchema(
  WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
  revokePublisherRoleDataSchemaV1,
);

export const workshopPublisherAdminMutationResultSchemaV1 = z.object({
  mutationId: workshopSecurityAuditEventIdSchema,
  publisherId: publisherIdSchema,
  securityRevision: workshopPublisherSecurityRevisionSchemaV1,
  status: workshopProfileStatusSchema,
  roles: canonicalRolesSchema,
  occurredAt: z.iso.datetime({ offset: true }),
});

export const workshopPublisherAdminMutationResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
  workshopPublisherAdminMutationResultSchemaV1,
);

/** Long enough for a whole package ID or work title, the longest values an administration list matches. */
export const WORKSHOP_ADMIN_SEARCH_MAX_CHARS = 128;

/**
 * The search text of an administration list, matched as a case-insensitive
 * substring. It is trimmed NFC with single spaces; empty searches nothing.
 */
export const workshopAdminSearchSchemaV1 = z.string()
  .max(WORKSHOP_ADMIN_SEARCH_MAX_CHARS)
  .transform((value) => value.normalize('NFC').trim().replace(/\s+/gu, ' '))
  .pipe(normalizedTextSchema.max(WORKSHOP_ADMIN_SEARCH_MAX_CHARS));

/** The ILIKE pattern of a non-empty search: a substring in which LIKE wildcards match themselves. */
export function workshopAdminSearchPattern(search: string): string {
  return `%${search.replace(/[\\%_]/gu, '\\$&')}%`;
}

/** A publisher's name as administration lists show it: the account's last known display name. */
export const workshopPublisherDisplayNameSchemaV1 = z.string().min(1).max(100);

/** A publisher's last known Discord username, which administration shows after an @. */
export const workshopPublisherUsernameSchemaV1 = z.string().min(1).max(80);

/**
 * An account named on an administration page, such as a work's publisher or the operator who
 * unlisted it: its name and @username, and the publisher ID its page is found by.
 */
export const workshopPublisherReferenceSchemaV1 = z.object({
  publisherId: publisherIdSchema,
  displayName: workshopPublisherDisplayNameSchemaV1,
  username: workshopPublisherUsernameSchemaV1,
});

export const listWorkshopPublishersQuerySchemaV1 = z.object({
  search: workshopAdminSearchSchemaV1.default(''),
  status: z.enum(['all', 'active', 'banned']).default('all'),
  role: z.enum(['all', 'moderator', 'admin']).default('all'),
  cursor: publisherIdSchema.nullable().default(null),
  limit: z.number().int().min(1).max(WORKSHOP_ADMIN_LIST_MAX_ITEMS).default(50),
});

export const workshopAdminHistoryCursorSchemaV1 = z.object({
  occurredAt: z.iso.datetime({ offset: true }),
  eventId: workshopSecurityAuditEventIdSchema,
});

export const listWorkshopAdminHistoryQuerySchemaV1 = z.object({
  cursor: workshopAdminHistoryCursorSchemaV1.nullable().default(null),
  limit: z.number().int().min(1).max(WORKSHOP_ADMIN_HISTORY_MAX_ITEMS).default(50),
});

export const workshopPublisherSummarySchemaV1 = z.object({
  publisherId: publisherIdSchema,
  securityRevision: workshopPublisherSecurityRevisionSchemaV1,
  username: workshopPublisherUsernameSchemaV1,
  displayName: workshopPublisherDisplayNameSchemaV1,
  status: workshopProfileStatusSchema,
  roles: canonicalRolesSchema,
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
  lastSeenAt: z.iso.datetime({ offset: true }),
  packageCount: z.number().int().nonnegative().safe(),
  publishedPackageCount: z.number().int().nonnegative().safe(),
  releaseCount: z.number().int().nonnegative().safe(),
});

export const workshopPublisherListReadModelSchemaV1 = z.object({
  items: z.array(workshopPublisherSummarySchemaV1)
    .max(WORKSHOP_ADMIN_LIST_MAX_ITEMS),
  nextCursor: publisherIdSchema.nullable(),
});

export const workshopPublisherListResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
  workshopPublisherListReadModelSchemaV1,
);

const workshopPackageAvailabilitySchemaV1 = z.enum([
  'available',
  'withdrawn',
]);

const workshopPackageAvailabilityRevisionSchemaV1 =
  z.number().int().nonnegative().safe();

export const workshopPublisherReleaseHistoryItemSchemaV1 = z.object({
  packageRecordId: z.uuidv7(),
  packageId: normalizedTextSchema.min(1).max(512),
  version: normalizedTextSchema.min(1).max(128),
  publishedAt: z.iso.datetime({ offset: true }),
  availability: workshopPackageAvailabilitySchemaV1,
  availabilityRevision: workshopPackageAvailabilityRevisionSchemaV1,
  availabilityUpdatedAt: z.iso.datetime({ offset: true }),
  deletedAt: z.iso.datetime({ offset: true }).nullable(),
  updatedAt: z.iso.datetime({ offset: true }),
}).superRefine((item, context) => {
  if ((item.deletedAt === null) !== (item.availability === 'available')) {
    context.addIssue({
      code: 'custom',
      path: ['availability'],
      message: 'Workshop package availability must match deletion state',
    });
  }
  if (
    (item.availabilityRevision % 2 === 0)
    !== (item.availability === 'available')
  ) {
    context.addIssue({
      code: 'custom',
      path: ['availabilityRevision'],
      message: 'Available package revisions must be even and withdrawn revisions odd',
    });
  }
  if (Date.parse(item.updatedAt) < Date.parse(item.availabilityUpdatedAt)) {
    context.addIssue({
      code: 'custom',
      path: ['updatedAt'],
      message: 'Workshop package update time must include its availability update',
    });
  }
  if (
    item.availability === 'withdrawn'
    && item.deletedAt !== null
    && Date.parse(item.deletedAt) !== Date.parse(item.availabilityUpdatedAt)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['deletedAt'],
      message: 'Workshop package withdrawal time must match its availability update',
    });
  }
});

export const workshopPublisherReleaseHistoryCursorSchemaV1 = z.object({
  publishedAt: z.iso.datetime({ offset: true }),
  packageId: normalizedTextSchema.min(1).max(512),
  version: normalizedTextSchema.min(1).max(128),
});

export const listWorkshopPublisherReleasesQuerySchemaV1 = z.object({
  cursor: workshopPublisherReleaseHistoryCursorSchemaV1.nullable().default(null),
  limit: z.number().int().min(1).max(WORKSHOP_ADMIN_HISTORY_MAX_ITEMS).default(50),
});

export const workshopPublisherReleaseHistoryReadModelSchemaV1 = z.object({
  publisherId: publisherIdSchema,
  items: z.array(workshopPublisherReleaseHistoryItemSchemaV1)
    .max(WORKSHOP_ADMIN_HISTORY_MAX_ITEMS),
  nextCursor: workshopPublisherReleaseHistoryCursorSchemaV1.nullable(),
});

export const workshopPublisherReleaseHistoryResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
  workshopPublisherReleaseHistoryReadModelSchemaV1,
);

export const workshopPublisherDetailReadModelSchemaV1 =
  workshopPublisherSummarySchemaV1.extend({
    /**
     * Server-derived actor/target relation used for explicit self-lockout
     * warnings. Internal profile identities remain private.
     */
    viewerIsTarget: z.boolean().default(false),
  });

export const workshopPublisherDetailResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
  workshopPublisherDetailReadModelSchemaV1,
);

const workshopPublisherPunishmentHistoryItemSchemaV1 = z.object({
  eventId: workshopSecurityAuditEventIdSchema,
  actorPublisherId: publisherIdSchema.nullable(),
  previousStatus: workshopProfileStatusSchema,
  nextStatus: workshopProfileStatusSchema,
  reason: workshopAdminReasonSchema.nullable(),
  occurredAt: z.iso.datetime({ offset: true }),
});

export const workshopPublisherPunishmentHistoryReadModelSchemaV1 = z.object({
  publisherId: publisherIdSchema,
  securityRevision: workshopPublisherSecurityRevisionSchemaV1,
  items: z.array(workshopPublisherPunishmentHistoryItemSchemaV1)
    .max(WORKSHOP_ADMIN_HISTORY_MAX_ITEMS),
  nextCursor: workshopAdminHistoryCursorSchemaV1.nullable(),
});

export const workshopPublisherPunishmentHistoryResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
  workshopPublisherPunishmentHistoryReadModelSchemaV1,
);

const workshopPublisherRoleHistoryItemSchemaV1 = z.object({
  eventId: workshopSecurityAuditEventIdSchema,
  actorPublisherId: publisherIdSchema.nullable(),
  action: z.enum(['granted', 'revoked', 'bootstrap']),
  role: workshopRoleSchema,
  reason: workshopAdminReasonSchema.nullable(),
  beforeRoles: canonicalRolesSchema.nullable(),
  afterRoles: canonicalRolesSchema.nullable(),
  occurredAt: z.iso.datetime({ offset: true }),
});

export const workshopPublisherRoleHistoryReadModelSchemaV1 = z.object({
  publisherId: publisherIdSchema,
  securityRevision: workshopPublisherSecurityRevisionSchemaV1,
  currentRoles: canonicalRolesSchema,
  items: z.array(workshopPublisherRoleHistoryItemSchemaV1)
    .max(WORKSHOP_ADMIN_HISTORY_MAX_ITEMS),
  nextCursor: workshopAdminHistoryCursorSchemaV1.nullable(),
});

export const workshopPublisherRoleHistoryResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
  workshopPublisherRoleHistoryReadModelSchemaV1,
);

const publisherAdministrationStatusAuditDataSchemaV1 = z.object({
  action: z.literal('status_changed'),
  mutationId: workshopSecurityAuditEventIdSchema,
  publisherId: publisherIdSchema,
  reason: workshopAdminReasonSchema,
  before: workshopPublisherSecurityStateSchemaV1,
  after: workshopPublisherSecurityStateSchemaV1,
});

const publisherAdministrationRoleAuditDataSchemaV1 = z.object({
  action: z.enum(['role_granted', 'role_revoked']),
  mutationId: workshopSecurityAuditEventIdSchema,
  publisherId: publisherIdSchema,
  role: workshopRoleSchema,
  roleGrantId: workshopRoleGrantIdSchema,
  reason: workshopAdminReasonSchema,
  before: workshopPublisherSecurityStateSchemaV1,
  after: workshopPublisherSecurityStateSchemaV1,
});

const workshopPublisherAdministrationAuditDataSchemaV1 =
  z.discriminatedUnion('action', [
    publisherAdministrationStatusAuditDataSchemaV1,
    publisherAdministrationRoleAuditDataSchemaV1,
  ]).superRefine((data, context) => {
    if (data.after.securityRevision !== data.before.securityRevision + 1) {
      context.addIssue({
        code: 'custom',
        path: ['after', 'securityRevision'],
        message: 'Workshop security revision must advance exactly once',
      });
    }
    if (data.action === 'status_changed') {
      if (data.before.status === data.after.status) {
        context.addIssue({
          code: 'custom',
          path: ['after', 'status'],
          message: 'Workshop publisher status audit must change status',
        });
      }
      if (data.before.roles.join('\u0000') !== data.after.roles.join('\u0000')) {
        context.addIssue({
          code: 'custom',
          path: ['after', 'roles'],
          message: 'Workshop publisher status audit must preserve roles',
        });
      }
      return;
    }
    if (data.before.status !== data.after.status) {
      context.addIssue({
        code: 'custom',
        path: ['after', 'status'],
        message: 'Workshop publisher role audit must preserve status',
      });
    }
    const assignedBefore = data.before.roles.includes(data.role);
    if (
      (data.action === 'role_granted' && assignedBefore)
      || (data.action === 'role_revoked' && !assignedBefore)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['before', 'roles'],
        message: 'Workshop publisher role audit must represent an effective change',
      });
    }
    const expectedRoles = data.action === 'role_granted'
      ? [...data.before.roles, data.role].sort(
          (left, right) => canonicalRoleOrder[left] - canonicalRoleOrder[right],
        )
      : data.before.roles.filter((role) => role !== data.role);
    if (expectedRoles.join('\u0000') !== data.after.roles.join('\u0000')) {
      context.addIssue({
        code: 'custom',
        path: ['after', 'roles'],
        message: 'Workshop publisher role audit transition is invalid',
      });
    }
  });

export const workshopPublisherAdministrationAuditCodec =
  createSingleVersionEnvelopeCodec({
    schemaVersion: WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
    dataSchema: workshopPublisherAdministrationAuditDataSchemaV1,
  });

export const workshopPublisherAdministrationErrorCodeSchema = z.enum([
  'PUBLISHER_NOT_FOUND',
  'ADMIN_STATE_CONFLICT',
  'MUTATION_ID_CONFLICT',
  'LAST_ACTIVE_ADMIN',
  'ADMIN_DATA_INTEGRITY_FAILED',
]);

export type WorkshopPublisherAdministrationErrorCode = z.infer<
  typeof workshopPublisherAdministrationErrorCodeSchema
>;

export class WorkshopPublisherAdministrationError extends Error {
  constructor(
    readonly code: WorkshopPublisherAdministrationErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'WorkshopPublisherAdministrationError';
  }
}
export type WorkshopPublisherAdminMutationResultV1 = z.infer<
  typeof workshopPublisherAdminMutationResultSchemaV1
>;
export type WorkshopPublisherReferenceV1 = z.infer<
  typeof workshopPublisherReferenceSchemaV1
>;
export type ListWorkshopPublishersQueryV1 = z.infer<
  typeof listWorkshopPublishersQuerySchemaV1
>;
export type ListWorkshopAdminHistoryQueryV1 = z.infer<
  typeof listWorkshopAdminHistoryQuerySchemaV1
>;
export type ListWorkshopPublisherReleasesQueryV1 = z.infer<
  typeof listWorkshopPublisherReleasesQuerySchemaV1
>;
export type WorkshopPublisherListReadModelV1 = z.infer<
  typeof workshopPublisherListReadModelSchemaV1
>;
export type WorkshopPublisherDetailReadModelV1 = z.infer<
  typeof workshopPublisherDetailReadModelSchemaV1
>;
export type WorkshopPublisherReleaseHistoryReadModelV1 = z.infer<
  typeof workshopPublisherReleaseHistoryReadModelSchemaV1
>;
export type WorkshopPublisherPunishmentHistoryReadModelV1 = z.infer<
  typeof workshopPublisherPunishmentHistoryReadModelSchemaV1
>;
export type WorkshopPublisherRoleHistoryReadModelV1 = z.infer<
  typeof workshopPublisherRoleHistoryReadModelSchemaV1
>;
export type WorkshopPublisherSecurityStateV1 = z.infer<
  typeof workshopPublisherSecurityStateSchemaV1
>;
export type WorkshopPublisherAdministrationAuditDataV1 = z.infer<
  typeof workshopPublisherAdministrationAuditDataSchemaV1
>;
