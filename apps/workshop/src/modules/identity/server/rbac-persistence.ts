import 'server-only';

import type {
  WorkshopProfileStatus,
  WorkshopRole,
} from '@/modules/identity/domain';

export type WorkshopRbacFailureCode =
  | 'PROFILE_BANNED'
  | 'FORBIDDEN'
  | 'TARGET_PROFILE_NOT_FOUND'
  | 'BOOTSTRAP_ALREADY_COMPLETED';

export type WorkshopRbacFailure = Readonly<{
  ok: false;
  code: WorkshopRbacFailureCode;
}>;

type WorkshopRoleMutationRecord = Readonly<{
  actorProfileId: string;
  targetPublisherId: string;
  role: WorkshopRole;
  auditEventId: string;
  occurredAt: Date;
}>;

export type WorkshopGrantRoleRecord = WorkshopRoleMutationRecord & Readonly<{
  roleGrantId: string;
}>;

export type WorkshopRevokeRoleRecord = WorkshopRoleMutationRecord;

export type WorkshopStatusMutationRecord = Readonly<{
  actorProfileId: string;
  targetPublisherId: string;
  status: WorkshopProfileStatus;
  auditEventId: string;
  occurredAt: Date;
}>;

export type WorkshopBootstrapAdminRecord = Readonly<{
  targetPublisherId: string;
  roleGrantId: string;
  auditEventId: string;
  occurredAt: Date;
}>;

export type WorkshopRoleMutationResult = Readonly<{
  targetProfileId: string;
  role: WorkshopRole;
  roleGrantId: string | null;
  changed: boolean;
}>;

export type WorkshopStatusMutationResult = Readonly<{
  targetProfileId: string;
  status: WorkshopProfileStatus;
  changed: boolean;
}>;

export type WorkshopBootstrapAdminResult = Readonly<{
  targetProfileId: string;
  roleGrantId: string;
}>;

export type WorkshopBootstrapAdminInspection = Readonly<{
  targetProfileId: string;
}>;

export type WorkshopRbacResult<Value> =
  | Readonly<{ ok: true; value: Value }>
  | WorkshopRbacFailure;

export interface WorkshopRbacPersistence {
  grantRole(
    record: WorkshopGrantRoleRecord,
  ): Promise<WorkshopRbacResult<WorkshopRoleMutationResult>>;
  revokeRole(
    record: WorkshopRevokeRoleRecord,
  ): Promise<WorkshopRbacResult<WorkshopRoleMutationResult>>;
  setProfileStatus(
    record: WorkshopStatusMutationRecord,
  ): Promise<WorkshopRbacResult<WorkshopStatusMutationResult>>;
  bootstrapAdmin(
    record: WorkshopBootstrapAdminRecord,
  ): Promise<WorkshopRbacResult<WorkshopBootstrapAdminResult>>;
}

export interface WorkshopAdminBootstrapPersistence {
  inspectBootstrapAdmin(
    targetPublisherId: string,
  ): Promise<WorkshopRbacResult<WorkshopBootstrapAdminInspection>>;
  bootstrapAdmin(
    record: WorkshopBootstrapAdminRecord,
  ): Promise<WorkshopRbacResult<WorkshopBootstrapAdminResult>>;
}
