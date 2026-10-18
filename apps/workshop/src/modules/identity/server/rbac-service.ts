import 'server-only';

import { publisherIdSchema } from '@/modules/content/domain';
import {
  workshopProfileIdSchema,
  workshopProfileStatusSchema,
  workshopRoleGrantIdSchema,
  workshopRoleSchema,
  workshopSecurityAuditEventIdSchema,
  WorkshopIdentityError,
} from '@/modules/identity/domain';
import { v7 as uuidV7 } from 'uuid';
import { z } from 'zod';

import type {
  WorkshopAdminBootstrapPersistence,
  WorkshopBootstrapAdminInspection,
  WorkshopBootstrapAdminResult,
  WorkshopRbacFailureCode,
  WorkshopRbacPersistence,
  WorkshopRbacResult,
  WorkshopRoleMutationResult,
  WorkshopStatusMutationResult,
} from './rbac-persistence';

const roleMutationInputSchema = z.strictObject({
  actorProfileId: workshopProfileIdSchema,
  targetPublisherId: publisherIdSchema,
  role: workshopRoleSchema,
});

const statusMutationInputSchema = z.strictObject({
  actorProfileId: workshopProfileIdSchema,
  targetPublisherId: publisherIdSchema,
  status: workshopProfileStatusSchema,
});

const bootstrapAdminInputSchema = z.strictObject({
  targetPublisherId: publisherIdSchema,
});

const failureMessages = {
  PROFILE_BANNED: 'The Workshop publisher profile is not active',
  FORBIDDEN: 'An active Workshop administrator is required',
  TARGET_PROFILE_NOT_FOUND: 'The target Workshop publisher profile does not exist',
  BOOTSTRAP_ALREADY_COMPLETED: 'A Workshop administrator has already been granted',
} as const satisfies Record<WorkshopRbacFailureCode, string>;

export type WorkshopRbacIdGenerator = () => string;
export type WorkshopRbacClock = () => Date;

function unwrapRbacResult<Value>(result: WorkshopRbacResult<Value>): Value {
  if (result.ok) return result.value;
  throw new WorkshopIdentityError(
    result.code,
    failureMessages[result.code],
  );
}

function createIds(generateId: WorkshopRbacIdGenerator) {
  return Object.freeze({
    roleGrantId: workshopRoleGrantIdSchema.parse(generateId()),
    auditEventId: workshopSecurityAuditEventIdSchema.parse(generateId()),
  });
}

export function createWorkshopRbacService(
  persistence: WorkshopRbacPersistence,
  generateId: WorkshopRbacIdGenerator = uuidV7,
  now: WorkshopRbacClock = () => new Date(),
) {
  return Object.freeze({
    async grantRole(input: unknown): Promise<WorkshopRoleMutationResult> {
      const parsed = roleMutationInputSchema.parse(input);
      const ids = createIds(generateId);
      return unwrapRbacResult(await persistence.grantRole({
        ...parsed,
        ...ids,
        occurredAt: now(),
      }));
    },

    async revokeRole(input: unknown): Promise<WorkshopRoleMutationResult> {
      const parsed = roleMutationInputSchema.parse(input);
      return unwrapRbacResult(await persistence.revokeRole({
        ...parsed,
        auditEventId: workshopSecurityAuditEventIdSchema.parse(generateId()),
        occurredAt: now(),
      }));
    },

    async setProfileStatus(input: unknown): Promise<WorkshopStatusMutationResult> {
      const parsed = statusMutationInputSchema.parse(input);
      return unwrapRbacResult(await persistence.setProfileStatus({
        ...parsed,
        auditEventId: workshopSecurityAuditEventIdSchema.parse(generateId()),
        occurredAt: now(),
      }));
    },

    async bootstrapAdmin(input: unknown): Promise<WorkshopBootstrapAdminResult> {
      const parsed = bootstrapAdminInputSchema.parse(input);
      const ids = createIds(generateId);
      return unwrapRbacResult(await persistence.bootstrapAdmin({
        ...parsed,
        ...ids,
        occurredAt: now(),
      }));
    },
  });
}

/** Deployment tooling exposes only the one-time bootstrap capability. */
export function createWorkshopAdminBootstrapService(
  persistence: WorkshopAdminBootstrapPersistence,
  generateId: WorkshopRbacIdGenerator = uuidV7,
  now: WorkshopRbacClock = () => new Date(),
) {
  const inspectBootstrapAdmin = async (
    input: unknown,
  ): Promise<WorkshopBootstrapAdminInspection> => {
    const parsed = bootstrapAdminInputSchema.parse(input);
    return unwrapRbacResult(await persistence.inspectBootstrapAdmin(
      parsed.targetPublisherId,
    ));
  };
  const bootstrapAdmin = async (input: unknown): Promise<WorkshopBootstrapAdminResult> => {
    const parsed = bootstrapAdminInputSchema.parse(input);
    const ids = createIds(generateId);
    return unwrapRbacResult(await persistence.bootstrapAdmin({
      ...parsed,
      ...ids,
      occurredAt: now(),
    }));
  };
  return Object.freeze({ bootstrapAdmin, inspectBootstrapAdmin });
}
