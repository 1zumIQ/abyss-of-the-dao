import 'server-only';

import { publisherIdSchema } from '@daoyuan/domain/mod-content/manifest';
import {
  workshopRoleGrantIdSchema,
  workshopSecurityAuditEventIdSchema,
  WorkshopIdentityError,
} from '@daoyuan/workshop-governance/identity/domain';
import { v7 as uuidV7 } from 'uuid';
import { z } from 'zod';

import type {
  WorkshopAdminBootstrapPersistence,
  WorkshopBootstrapAdminInspection,
  WorkshopBootstrapAdminResult,
  WorkshopRbacFailureCode,
  WorkshopRbacResult,
} from './rbac-persistence';

const bootstrapAdminInputSchema = z.strictObject({
  targetPublisherId: publisherIdSchema,
});

const failureMessages = {
  PROFILE_BANNED: 'The Workshop publisher profile is not active',
  FORBIDDEN: 'An active Workshop administrator is required',
  TARGET_PROFILE_NOT_FOUND: 'The target Workshop publisher profile does not exist',
  BOOTSTRAP_ALREADY_COMPLETED: 'A Workshop administrator has already been granted',
} as const satisfies Record<WorkshopRbacFailureCode, string>;

type WorkshopRbacIdGenerator = () => string;
type WorkshopRbacClock = () => Date;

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
