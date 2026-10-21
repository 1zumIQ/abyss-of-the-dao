import { publisherIdSchema } from '@/modules/content/domain';
import { discordPublicDisplayNameSchema } from '@daoyuan/auth/contracts';
import { z } from 'zod';

export const WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES = 8 * 1024 * 1024;
export const workshopProfileIdSchema = z.uuidv7();
export const workshopRoleGrantIdSchema = z.uuidv7();
export const workshopSecurityAuditEventIdSchema = z.uuidv7();
export const workshopProfileStatusSchema = z.enum(['active', 'banned']);
export const workshopRoleSchema = z.enum(['moderator', 'admin']);
export const workshopPublisherPublicProjectionRevisionSchema =
  z.number().int().nonnegative().safe();

export const workshopPublisherPublicProjectionSchema = z.strictObject({
  publicDisplayName: discordPublicDisplayNameSchema,
  publicProjectionRevision: workshopPublisherPublicProjectionRevisionSchema,
  publicProjectionChangedAt: z.date(),
});

const uniqueRolesSchema = z.array(workshopRoleSchema).max(2).superRefine((roles, context) => {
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

export const workshopCapabilitySchema = z.enum([
  'create_mod',
  'edit_owned_mod',
  'submit_owned_mod',
  'review_mod',
  'moderate_packages',
  'manage_dlc',
  'manage_roles',
  'manage_cleanup',
  'manage_notifications',
]);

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
export type WorkshopPublisherPublicProjection = z.infer<
  typeof workshopPublisherPublicProjectionSchema
>;
export type WorkshopActor = z.infer<typeof workshopActorSchema>;
export type WorkshopCapability = z.infer<typeof workshopCapabilitySchema>;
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
