import 'server-only';

export type WorkshopRbacFailureCode =
  | 'PROFILE_BANNED'
  | 'FORBIDDEN'
  | 'TARGET_PROFILE_NOT_FOUND'
  | 'BOOTSTRAP_ALREADY_COMPLETED';

export type WorkshopRbacFailure = Readonly<{
  ok: false;
  code: WorkshopRbacFailureCode;
}>;

export type WorkshopBootstrapAdminRecord = Readonly<{
  targetPublisherId: string;
  roleGrantId: string;
  auditEventId: string;
  occurredAt: Date;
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

export interface WorkshopAdminBootstrapPersistence {
  inspectBootstrapAdmin(
    targetPublisherId: string,
  ): Promise<WorkshopRbacResult<WorkshopBootstrapAdminInspection>>;
  bootstrapAdmin(
    record: WorkshopBootstrapAdminRecord,
  ): Promise<WorkshopRbacResult<WorkshopBootstrapAdminResult>>;
}
