import { describe, expect, it } from '@jest/globals';

import {
  buildPackageModerationMutation,
  buildPublisherAdministrationMutation,
  canonicalizeAdministrationReason,
} from './commands';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39501';
const mutationId = '019b1022-8a8e-7a86-96e8-3d458ac39502';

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

  it('uses nullable expectedDeletedAt as the package visibility CAS token', () => {
    expect(buildPackageModerationMutation({
      action: 'soft-delete',
      deletedAt: null,
      expectedUpdatedAt: '2026-07-19T00:00:00.000Z',
      packageRecordId,
      reason: 'Policy violation',
    })).toMatchObject({
      method: 'DELETE',
      body: { data: {
        expectedDeletedAt: null,
        expectedUpdatedAt: '2026-07-19T00:00:00.000Z',
      } },
    });
    expect(buildPackageModerationMutation({
      action: 'restore',
      deletedAt: '2026-07-19T01:00:00.000Z',
      expectedUpdatedAt: '2026-07-19T01:00:00.000Z',
      packageRecordId,
      reason: 'Appeal accepted',
    })).toMatchObject({
      method: 'POST',
      body: { data: {
        expectedDeletedAt: '2026-07-19T01:00:00.000Z',
        expectedUpdatedAt: '2026-07-19T01:00:00.000Z',
      } },
    });
  });

  it('canonicalizes human reasons before domain validation', () => {
    expect(canonicalizeAdministrationReason('  Cafe\u0301\r\nreview  '))
      .toBe('Café\nreview');
  });
});
