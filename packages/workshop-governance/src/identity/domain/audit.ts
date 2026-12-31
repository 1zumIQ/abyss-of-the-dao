import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import {
  workshopProfileIdSchema,
  workshopProfileStatusSchema,
  workshopRoleGrantIdSchema,
  workshopRoleSchema,
} from './contracts';

const WORKSHOP_SECURITY_AUDIT_SCHEMA_VERSION = 1 as const;

const roleAuditDataSchema = z.object({
  action: z.enum(['role_granted', 'role_revoked', 'bootstrap_admin']),
  role: workshopRoleSchema,
  roleGrantId: workshopRoleGrantIdSchema,
  subjectProfileId: workshopProfileIdSchema,
});

const statusAuditDataSchema = z.object({
  action: z.literal('profile_status_changed'),
  previousStatus: workshopProfileStatusSchema,
  nextStatus: workshopProfileStatusSchema,
  subjectProfileId: workshopProfileIdSchema,
});

const workshopSecurityAuditDataSchema = z.discriminatedUnion('action', [
  roleAuditDataSchema,
  statusAuditDataSchema,
]);

export const workshopSecurityAuditCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WORKSHOP_SECURITY_AUDIT_SCHEMA_VERSION,
  dataSchema: workshopSecurityAuditDataSchema,
});

export type WorkshopSecurityAuditData = z.infer<typeof workshopSecurityAuditDataSchema>;
