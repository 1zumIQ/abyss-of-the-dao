import {
  WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
  grantWorkshopPublisherRoleCommandSchemaV1,
  revokeWorkshopPublisherRoleCommandSchemaV1,
  setWorkshopPublisherStatusCommandSchemaV1,
  type WorkshopPublisherDetailReadModelV1,
  type WorkshopRole,
} from '@daoyuan/workshop-governance/identity/domain';
import {
  restoreWorkshopPackageReleaseCommandCodec,
  restoreWorkshopPackageCommandCodec,
  softDeleteWorkshopPackageCommandCodec,
  yankWorkshopPackageReleaseCommandCodec,
  type WorkshopPackageModerationStateV1,
  type WorkshopPackageReleaseModerationStateV1,
} from '@daoyuan/workshop-governance/moderation/domain';
import type { WorkshopRequestReport } from '@daoyuan/workshop-client/data';

export type PackageAvailability = WorkshopPackageModerationStateV1['availability'];
export type ReleaseAvailability = WorkshopPackageReleaseModerationStateV1['availability'];

export type PublisherAdministrationOperation =
  | 'status:ban'
  | 'status:unban'
  | `role:${'grant' | 'revoke'}:${WorkshopRole}`;

/** The server handler that answers a publisher operation, which its failure report names. */
export function publisherAdministrationReport(operation: PublisherAdministrationOperation): WorkshopRequestReport {
  return {
    subsystem: 'administration',
    operation: operation.startsWith('status:') ? 'set_publisher_status'
      : operation.startsWith('role:grant:') ? 'grant_publisher_role' : 'revoke_publisher_role',
  };
}

export function canonicalizeAdministrationReason(value: string): string {
  return value.replaceAll('\r\n', '\n').replaceAll('\r', '\n').normalize('NFC').trim();
}

export function buildPublisherAdministrationMutation(input: Readonly<{
  mutationId: string;
  operation: PublisherAdministrationOperation;
  publisher: Pick<
    WorkshopPublisherDetailReadModelV1,
    'publisherId' | 'roles' | 'securityRevision' | 'status'
  >;
  reason: string;
}>) {
  const { mutationId, operation, publisher, reason } = input;
  if (operation.startsWith('status:')) {
    const status = operation === 'status:ban' ? 'banned' : 'active';
    return Object.freeze({
      pathname: `/workshop/api/admin/publishers/${encodeURIComponent(publisher.publisherId)}/status`,
      method: 'PUT' as const,
      body: setWorkshopPublisherStatusCommandSchemaV1.parse({
        schemaVersion: WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
        data: {
          mutationId,
          publisherId: publisher.publisherId,
          expectedSecurityRevision: publisher.securityRevision,
          expectedStatus: publisher.status,
          status,
          reason,
        },
      }),
    });
  }

  const [, action, role] = operation.split(':') as [
    'role',
    'grant' | 'revoke',
    WorkshopRole,
  ];
  const base = {
    mutationId,
    publisherId: publisher.publisherId,
    expectedSecurityRevision: publisher.securityRevision,
    reason,
    role,
  };
  if (action === 'grant') {
    return Object.freeze({
      pathname: `/workshop/api/admin/roles/${encodeURIComponent(publisher.publisherId)}/${role}`,
      method: 'PUT' as const,
      body: grantWorkshopPublisherRoleCommandSchemaV1.parse({
        schemaVersion: WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
        data: { ...base, action, expectedAssigned: false },
      }),
    });
  }
  return Object.freeze({
    pathname: `/workshop/api/admin/roles/${encodeURIComponent(publisher.publisherId)}/${role}`,
    method: 'DELETE' as const,
    body: revokeWorkshopPublisherRoleCommandSchemaV1.parse({
      schemaVersion: WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
      data: { ...base, action, expectedAssigned: true },
    }),
  });
}

/** The only moderation transition a package allows from its visible availability, and the handler that runs it. */
export function packageModerationTransition(availability: PackageAvailability) {
  return availability === 'available'
    ? { action: 'soft-delete', nextAvailability: 'withdrawn', report: { subsystem: 'moderation', operation: 'soft_delete_package' } } as const
    : { action: 'restore', nextAvailability: 'available', report: { subsystem: 'moderation', operation: 'restore_package' } } as const;
}

/** The only moderation transition a release allows from its visible availability. */
export function releaseModerationTransition(availability: ReleaseAvailability) {
  return availability === 'available'
    ? { action: 'yank', nextAvailability: 'yanked', report: { subsystem: 'moderation', operation: 'yank_release' } } as const
    : { action: 'restore', nextAvailability: 'available', report: { subsystem: 'moderation', operation: 'restore_release' } } as const;
}

export function buildPackageModerationMutation(input: Readonly<{
  availability: PackageAvailability;
  availabilityRevision: number;
  availabilityUpdatedAt: string;
  mutationId: string;
  packageRecordId: string;
  reason: string;
}>) {
  const base = {
    mutationId: input.mutationId,
    packageRecordId: input.packageRecordId,
    expectedAvailabilityRevision: input.availabilityRevision,
    expectedAvailabilityUpdatedAt: input.availabilityUpdatedAt,
    reason: input.reason,
  };
  const packagePath =
    `/workshop/api/admin/packages/${encodeURIComponent(input.packageRecordId)}`;
  if (packageModerationTransition(input.availability).action === 'soft-delete') {
    return Object.freeze({
      pathname: packagePath,
      method: 'DELETE' as const,
      body: softDeleteWorkshopPackageCommandCodec.encode({
        ...base,
        expectedAvailability: 'available',
      }),
    });
  }
  return Object.freeze({
    pathname: `${packagePath}/restore`,
    method: 'POST' as const,
    body: restoreWorkshopPackageCommandCodec.encode({
      ...base,
      expectedAvailability: 'withdrawn',
    }),
  });
}

export function buildPackageReleaseModerationMutation(input: Readonly<{
  availability: ReleaseAvailability;
  availabilityRevision: number;
  availabilityUpdatedAt: string;
  mutationId: string;
  packageRecordId: string;
  releaseId: string;
  reason: string;
}>) {
  const base = {
    mutationId: input.mutationId,
    packageRecordId: input.packageRecordId,
    releaseId: input.releaseId,
    expectedAvailabilityRevision: input.availabilityRevision,
    expectedAvailabilityUpdatedAt: input.availabilityUpdatedAt,
    reason: input.reason,
  };
  const releasePath = [
    '/workshop/api/admin/packages',
    encodeURIComponent(input.packageRecordId),
    'releases',
    encodeURIComponent(input.releaseId),
  ].join('/');
  if (releaseModerationTransition(input.availability).action === 'yank') {
    return Object.freeze({
      pathname: releasePath,
      method: 'DELETE' as const,
      body: yankWorkshopPackageReleaseCommandCodec.encode({
        ...base,
        expectedAvailability: 'available',
      }),
    });
  }
  return Object.freeze({
    pathname: `${releasePath}/restore`,
    method: 'POST' as const,
    body: restoreWorkshopPackageReleaseCommandCodec.encode({
      ...base,
      expectedAvailability: 'yanked',
    }),
  });
}
