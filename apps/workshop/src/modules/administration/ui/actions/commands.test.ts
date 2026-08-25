import { describe, expect, it } from 'vitest';

import {
  buildPackageModerationMutation,
  buildPackageReleaseModerationMutation,
  buildPublisherAdministrationMutation,
  canonicalizeAdministrationReason,
} from './commands';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39501';
const mutationId = '019b1022-8a8e-7a86-96e8-3d458ac39502';
const releaseId = '019b1022-8a8e-7a86-96e8-3d458ac39503';

describe('Workshop administration UI commands', () => {
  it('builds status and role commands from the exact visible security state', () => {
    const publisher = {
      publisherId,
      securityRevision: 7,
      status: 'active' as const,
      roles: ['moderator'] as Array<'admin' | 'moderator'>,
    };
    expect(buildPublisherAdministrationMutation({
      mutationId,
      operation: 'status:ban',
      publisher,
      reason: 'Policy violation',
    })).toMatchObject({
      method: 'PUT',
      body: {
        schemaVersion: 1,
        data: {
          mutationId,
          expectedSecurityRevision: 7,
          expectedStatus: 'active',
          status: 'banned',
        },
      },
    });
    expect(buildPublisherAdministrationMutation({
      mutationId,
      operation: 'role:revoke:moderator',
      publisher,
      reason: 'Role rotation',
    })).toMatchObject({
      method: 'DELETE',
      body: { data: { expectedAssigned: true, role: 'moderator' } },
    });
  });

  it('writes only v1 package availability commands from the exact CAS token', () => {
    const withdrawal = buildPackageModerationMutation({
      action: 'soft-delete',
      availability: 'available',
      availabilityRevision: 8,
      availabilityUpdatedAt: '2026-07-19T00:00:00.000Z',
      mutationId,
      packageRecordId,
      reason: 'Policy violation',
    });
    expect(withdrawal).toMatchObject({
      method: 'DELETE',
      body: {
        schemaVersion: 1,
        data: {
          mutationId,
          expectedAvailability: 'available',
          expectedAvailabilityRevision: 8,
          expectedAvailabilityUpdatedAt: '2026-07-19T00:00:00.000Z',
        },
      },
    });
    expect(withdrawal.body.data).not.toHaveProperty('deletedAt');
    expect(withdrawal.body.data).not.toHaveProperty('updatedAt');

    const restore = buildPackageModerationMutation({
      action: 'restore',
      availability: 'withdrawn',
      availabilityRevision: 9,
      availabilityUpdatedAt: '2026-07-19T01:00:00.000Z',
      mutationId,
      packageRecordId,
      reason: 'Appeal accepted',
    });
    expect(restore).toMatchObject({
      method: 'POST',
      body: {
        schemaVersion: 1,
        data: {
          mutationId,
          expectedAvailability: 'withdrawn',
          expectedAvailabilityRevision: 9,
          expectedAvailabilityUpdatedAt: '2026-07-19T01:00:00.000Z',
        },
      },
    });
  });

  it('canonicalizes human reasons before domain validation', () => {
    expect(canonicalizeAdministrationReason('  Cafe\u0301\r\nreview  '))
      .toBe('Café\nreview');
  });

  it('builds v1 exact Release availability commands from the visible CAS token', () => {
    expect(buildPackageReleaseModerationMutation({
      action: 'yank',
      availability: 'available',
      availabilityRevision: 0,
      availabilityUpdatedAt: '2026-07-19T00:00:00.000Z',
      mutationId,
      packageRecordId,
      releaseId,
      reason: 'Security review',
    })).toMatchObject({
      pathname: `/workshop/api/admin/packages/${packageRecordId}/releases/${releaseId}`,
      method: 'DELETE',
      body: {
        schemaVersion: 1,
        data: {
          mutationId,
          releaseId,
          expectedAvailability: 'available',
          expectedAvailabilityRevision: 0,
        },
      },
    });

    expect(buildPackageReleaseModerationMutation({
      action: 'restore',
      availability: 'yanked',
      availabilityRevision: 1,
      availabilityUpdatedAt: '2026-07-19T01:00:00.000Z',
      mutationId,
      packageRecordId,
      releaseId,
      reason: 'Appeal accepted',
    })).toMatchObject({
      pathname: `/workshop/api/admin/packages/${packageRecordId}/releases/${releaseId}/restore`,
      method: 'POST',
      body: {
        schemaVersion: 1,
        data: {
          expectedAvailability: 'yanked',
          expectedAvailabilityRevision: 1,
        },
      },
    });
  });
});
