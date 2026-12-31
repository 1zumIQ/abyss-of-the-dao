import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import { markExpectedRejection } from '@daoyuan/monitoring/expected-rejection';
import { publisherIdSchema } from '@daoyuan/domain/mod-content/primitives';
import { discordPublicDisplayNameSchema } from '@daoyuan/auth/contracts';
import * as z from 'zod';

export const WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES = 16 * 1024 * 1024;

/**
 * The quota allocation of a package's unpublished content: a MOD charges its
 * bytes to the package owner, a DLC charges nobody and records no bytes.
 */
export function unpublishedContentCharge(
  target: Readonly<{ packageType: WorkshopPackageType; ownerProfileId: string | null }>,
  payloadBytes: number,
): Readonly<{ contentOwnerProfileId: string | null; contentBytes: number }> {
  return target.packageType === 'mod'
    ? { contentOwnerProfileId: target.ownerProfileId, contentBytes: payloadBytes }
    : { contentOwnerProfileId: null, contentBytes: 0 };
}

export const workshopProfileIdSchema = z.uuidv7();
export const workshopRoleGrantIdSchema = z.uuidv7();
export const workshopSecurityAuditEventIdSchema = z.uuidv7();
export const workshopProfileStatusSchema = z.enum(['active', 'banned']);
export const workshopRoleSchema = z.enum(['moderator', 'admin']);
const workshopPublisherPublicProjectionRevisionSchema =
  z.number().int().nonnegative().safe();

export const workshopPublisherPublicProjectionSchema = z.strictObject({
  publicDisplayName: discordPublicDisplayNameSchema,
  publicProjectionRevision: workshopPublisherPublicProjectionRevisionSchema,
  publicProjectionChangedAt: z.date(),
});

const uniqueRolesSchema = z.array(workshopRoleSchema).max(workshopRoleSchema.options.length).superRefine((roles, context) => {
  if (new Set(roles).size !== roles.length) {
    context.addIssue({ code: 'custom', message: 'Workshop roles must be unique' });
  }
});

export const workshopActorSchema = z.strictObject({
  profileId: workshopProfileIdSchema,
  publisherId: publisherIdSchema,
  status: workshopProfileStatusSchema,
  roles: uniqueRolesSchema,
});

export const workshopIdentityErrorCodeSchema = z.enum([
  'AUTHENTICATION_REQUIRED',
  'PROFILE_BANNED',
  'FORBIDDEN',
  'IDENTITY_CONFLICT',
  'PUBLISHER_ID_COLLISION',
  'PROFILE_USAGE_MISSING',
  'TARGET_PROFILE_NOT_FOUND',
  'BOOTSTRAP_ALREADY_COMPLETED',
]);

export type WorkshopProfileStatus = z.infer<typeof workshopProfileStatusSchema>;
export type WorkshopRole = z.infer<typeof workshopRoleSchema>;
export type WorkshopActor = z.infer<typeof workshopActorSchema>;
export type WorkshopCapability =
  | 'create_mod'
  | 'edit_owned_mod'
  | 'submit_owned_mod'
  | 'edit_any_mod'
  | 'submit_any_mod'
  | 'review_mod'
  | 'moderate_packages'
  | 'manage_dlc'
  | 'manage_roles'
  | 'manage_cleanup'
  | 'manage_notifications'
  | 'manage_script_review';
export type WorkshopIdentityErrorCode = z.infer<typeof workshopIdentityErrorCodeSchema>;

const workshopIdentityErrorIdentities = new WeakSet<object>();

export class WorkshopIdentityError extends Error {
  constructor(
    readonly code: WorkshopIdentityErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'WorkshopIdentityError';
    if (code === 'AUTHENTICATION_REQUIRED' || code === 'PROFILE_BANNED' || code === 'FORBIDDEN') {
      markExpectedRejection(this);
    }
    workshopIdentityErrorIdentities.add(this);
  }
}

export function isAuthenticWorkshopIdentityError(
  error: unknown,
): error is WorkshopIdentityError {
  return typeof error === 'object'
    && error !== null
    && workshopIdentityErrorIdentities.has(error);
}
