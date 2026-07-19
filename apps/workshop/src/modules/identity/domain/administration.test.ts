import { describe, expect, it } from '@jest/globals';

import {
  grantWorkshopPublisherRoleCommandSchemaV1,
  setWorkshopPublisherStatusCommandSchemaV1,
  workshopPublisherAdministrationAuditCodec,
  workshopPublisherSummarySchemaV1,
  type WorkshopPublisherAdministrationAuditDataV1,
} from './administration';

const mutationId = '01890d57-02d8-7cc1-98a1-123456789abc';
const publisherId = `pub_v1_${'a'.repeat(32)}`;

describe('Workshop publisher administration contracts', () => {
  it('accepts versioned V1 status commands with normalized reasons', () => {
    const command = {
      schemaVersion: 1,
      data: {
        mutationId,
        publisherId,
        expectedSecurityRevision: 0,
        expectedStatus: 'active',
        status: 'banned',
        reason: 'Repeated publication policy violations',
      },
    } as const;

    expect(setWorkshopPublisherStatusCommandSchemaV1.parse(command)).toEqual(command);
    expect(setWorkshopPublisherStatusCommandSchemaV1.safeParse({
      ...command,
      schemaVersion: 2,
    }).success).toBe(false);
    expect(setWorkshopPublisherStatusCommandSchemaV1.parse({
      ...command,
      data: { ...command.data, trustedByClient: true },
    })).toEqual(command);
    expect(setWorkshopPublisherStatusCommandSchemaV1.safeParse({
      ...command,
      data: { ...command.data, reason: ' surrounding whitespace ' },
    }).success).toBe(false);
    expect(setWorkshopPublisherStatusCommandSchemaV1.safeParse({
      ...command,
      data: { ...command.data, status: 'active' },
    }).success).toBe(false);
  });

  it('binds role intent, expected assignment, and mutation identity', () => {
    expect(grantWorkshopPublisherRoleCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: {
        mutationId,
        publisherId,
        expectedSecurityRevision: 0,
        action: 'grant',
        role: 'moderator',
        expectedAssigned: false,
        reason: 'Assign moderation coverage',
      },
    }).success).toBe(true);
    expect(grantWorkshopPublisherRoleCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: {
        mutationId,
        publisherId,
        expectedSecurityRevision: 0,
        action: 'grant',
        role: 'moderator',
        expectedAssigned: true,
        reason: 'Assign moderation coverage',
      },
    }).success).toBe(false);
  });

  it('validates audit transitions, strips same-version additions, and fails future closed', () => {
    const data: WorkshopPublisherAdministrationAuditDataV1 = {
      action: 'status_changed' as const,
      mutationId,
      publisherId,
      reason: 'Repeated publication policy violations',
      before: { securityRevision: 0, status: 'active', roles: ['moderator'] },
      after: { securityRevision: 1, status: 'banned', roles: ['moderator'] },
    };
    expect(workshopPublisherAdministrationAuditCodec.encode(data)).toEqual({
      schemaVersion: 1,
      data,
    });
    expect(workshopPublisherAdministrationAuditCodec.safeDecode({
      schemaVersion: 2,
      data,
    }).success).toBe(false);
    expect(workshopPublisherAdministrationAuditCodec.decode({
      schemaVersion: 1,
      data: { ...data, hiddenSubject: 'discord-subject' },
    })).toEqual({ schemaVersion: 1, data });
    expect(workshopPublisherAdministrationAuditCodec.safeDecode({
      schemaVersion: 1,
      data: {
        ...data,
        after: { ...data.after, securityRevision: 2 },
      },
    }).success).toBe(false);
  });

  it('preserves auth-valid Discord display data in safe publisher DTOs', () => {
    const decomposedDisplayName = 'Cafe\u0301';
    expect(workshopPublisherSummarySchemaV1.parse({
      publisherId,
      securityRevision: 0,
      username: decomposedDisplayName,
      displayName: decomposedDisplayName,
      status: 'active',
      roles: [],
      createdAt: '2026-07-19T00:00:00.000Z',
      updatedAt: '2026-07-19T00:00:00.000Z',
      lastSeenAt: '2026-07-19T00:00:00.000Z',
      packageCount: 0,
      publishedPackageCount: 0,
      releaseCount: 0,
    })).toMatchObject({
      username: decomposedDisplayName,
      displayName: decomposedDisplayName,
    });
  });
});
