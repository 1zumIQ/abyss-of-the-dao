import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  workshopProfileIdSchema,
  workshopProfileStatusSchema,
  workshopRoleGrantIdSchema,
  workshopRoleSchema,
} from './contracts';

export const WORKSHOP_SECURITY_AUDIT_SCHEMA_VERSION = 1 as const;

const roleAuditDataSchema = z.strictObject({
  action: z.enum(['role_granted', 'role_revoked', 'bootstrap_admin']),
  role: workshopRoleSchema,
  roleGrantId: workshopRoleGrantIdSchema,
  subjectProfileId: workshopProfileIdSchema,
});

const statusAuditDataSchema = z.strictObject({
  action: z.literal('profile_status_changed'),
  previousStatus: workshopProfileStatusSchema,
  nextStatus: workshopProfileStatusSchema,
  subjectProfileId: workshopProfileIdSchema,
});

export const workshopSecurityAuditDataSchema = z.discriminatedUnion('action', [
  roleAuditDataSchema,
  statusAuditDataSchema,
]);

const currentEnvelopeSchema = createEnvelopeSchema(
  WORKSHOP_SECURITY_AUDIT_SCHEMA_VERSION,
  workshopSecurityAuditDataSchema,
);

export const workshopSecurityAuditCodec = createVersionedEnvelopeCodec({
  schemaVersion: WORKSHOP_SECURITY_AUDIT_SCHEMA_VERSION,
  dataSchema: workshopSecurityAuditDataSchema,
  persistedSchema: currentEnvelopeSchema,
  migrate: (persisted) => persisted.data,
});

export type WorkshopSecurityAuditData = z.infer<typeof workshopSecurityAuditDataSchema>;
