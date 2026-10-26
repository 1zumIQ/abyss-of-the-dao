import { z } from 'zod';

import {
  WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
  grantWorkshopPublisherRoleCommandSchemaV1,
  revokeWorkshopPublisherRoleCommandSchemaV1,
  setWorkshopPublisherStatusCommandSchemaV1,
  type WorkshopPublisherDetailReadModelV1,
} from '@daoyuan/workshop-governance/identity/domain';
import {
  restoreWorkshopPackageReleaseCommandCodec,
  restoreWorkshopPackageCommandCodec,
  softDeleteWorkshopPackageCommandCodec,
  yankWorkshopPackageReleaseCommandCodec,
} from '@daoyuan/workshop-governance/moderation/domain';

export const publisherAdministrationOperationSchema = z.enum([
  'status:ban',
  'status:unban',
  'role:grant:moderator',
  'role:revoke:moderator',
  'role:grant:admin',
  'role:revoke:admin',
]);

export type PublisherAdministrationOperation = z.infer<
  typeof publisherAdministrationOperationSchema
>;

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
    'admin' | 'moderator',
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

/** The only moderation transition a package allows from its visible availability. */
export function packageModerationTransition(availability: 'available' | 'withdrawn') {
  return availability === 'available'
    ? { action: 'soft-delete', nextAvailability: 'withdrawn' } as const
    : { action: 'restore', nextAvailability: 'available' } as const;
}

/** The only moderation transition a release allows from its visible availability. */
export function releaseModerationTransition(availability: 'available' | 'yanked') {
  return availability === 'available'
    ? { action: 'yank', nextAvailability: 'yanked' } as const
    : { action: 'restore', nextAvailability: 'available' } as const;
}

export function buildPackageModerationMutation(input: Readonly<{
  availability: 'available' | 'withdrawn';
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
  availability: 'available' | 'yanked';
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
