import type { ResolverIssueV1 } from '@/modules/resolution/domain';

export const workshopConfigurationErrorCodes = [
  'CONFIGURATION_NOT_FOUND',
  'CONFIGURATION_REVISION_CONFLICT',
  'CONFIGURATION_REVISION_EXHAUSTED',
  'CONFIGURATION_QUOTA_EXCEEDED',
  'CONFIGURATION_RESPONSE_TOO_LARGE',
  'CONFIGURATION_LIST_CURSOR_INVALID',
  'CONFIGURATION_DATA_INVALID',
  'CONFIGURATION_RESOLUTION_FAILED',
  'CONFIGURATION_CORE_IMMUTABLE',
  'UPGRADE_TARGET_INVALID',
  'UPGRADE_PLAN_EMPTY',
  'UPGRADE_PLAN_STALE',
] as const;

export type WorkshopConfigurationErrorCode =
  typeof workshopConfigurationErrorCodes[number];

export class WorkshopConfigurationError extends Error {
  readonly currentRevision: number | undefined;

  constructor(
    readonly code: WorkshopConfigurationErrorCode,
    message: string,
    readonly issues: readonly ResolverIssueV1[] = [],
    options?: ErrorOptions & Readonly<{ currentRevision?: number }>,
  ) {
    super(message, options);
    this.name = 'WorkshopConfigurationError';
    this.currentRevision = options?.currentRevision;
  }
}
