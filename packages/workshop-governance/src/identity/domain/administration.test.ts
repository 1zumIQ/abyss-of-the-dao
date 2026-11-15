import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  WORKSHOP_ADMIN_SEARCH_MAX_CHARS,
  grantWorkshopPublisherRoleCommandSchemaV1,
  listWorkshopPublishersQuerySchemaV1,
  setWorkshopPublisherStatusCommandSchemaV1,
  workshopAdminSearchPattern,
  workshopAdminSearchSchemaV1,
  workshopPublisherAdministrationAuditCodec,
  workshopPublisherDetailReadModelSchemaV1,
  workshopPublisherReleaseHistoryItemSchemaV1,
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

  it('reads the shipped frozen v1 audit bytes at the current reader', () => {
    // Frozen bytes of the release-revision v1 audit writer; the codec is
    // single-version, so the fixture pins the current reader against them.
    expect(decodeFrozenBytes(
      workshopPublisherAdministrationAuditCodec,
      '{"schemaVersion":1,"data":{"action":"status_changed","mutationId":"01890d57-02d8-7cc1-98a1-123456789abc","publisherId":"pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","reason":"Repeated publication policy violations","before":{"securityRevision":0,"status":"active","roles":["moderator"]},"after":{"securityRevision":1,"status":"banned","roles":["moderator"]}}}',
    ).data).toMatchObject({
      action: 'status_changed',
      before: { securityRevision: 0, status: 'active' },
      after: { securityRevision: 1, status: 'banned' },
    });
  });

  it('normalizes list search text and bounds it before matching', () => {
    expect(workshopAdminSearchSchemaV1.parse('  Café \n  Studio ')).toBe('Café Studio');
    expect(workshopAdminSearchSchemaV1.parse('   ')).toBe('');
    expect(workshopAdminSearchSchemaV1.safeParse('a'.repeat(WORKSHOP_ADMIN_SEARCH_MAX_CHARS)).success)
      .toBe(true);
    expect(workshopAdminSearchSchemaV1.safeParse('a'.repeat(WORKSHOP_ADMIN_SEARCH_MAX_CHARS + 1)).success)
      .toBe(false);
    expect(workshopAdminSearchSchemaV1.safeParse('\uD800').success).toBe(false);
    expect(listWorkshopPublishersQuerySchemaV1.parse({})).toMatchObject({ search: '' });
    expect(workshopAdminSearchPattern('50%_off\\')).toBe('%50\\%\\_off\\\\%');
  });

  it('preserves auth-valid Discord display data in safe publisher DTOs', () => {
    const decomposedDisplayName = 'Cafe\u0301';
    const summary = {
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
    };
    expect(workshopPublisherSummarySchemaV1.parse(summary)).toMatchObject({
      username: decomposedDisplayName,
      displayName: decomposedDisplayName,
    });
    expect(workshopPublisherDetailReadModelSchemaV1.parse(summary)).toEqual({
      ...summary,
      viewerIsTarget: false,
    });
    expect(workshopPublisherDetailReadModelSchemaV1.parse({
      ...summary,
      viewerIsTarget: true,
    })).toEqual({
      ...summary,
      viewerIsTarget: true,
    });
  });

  it('adds a package availability token to V1 release history additively', () => {
    const item = {
      packageRecordId: '0198a111-2222-7333-8444-555555555560',
      packageId: `mod:${publisherId}.snow`,
      version: '1.0.0',
      publishedAt: '2026-07-19T00:00:00.000Z',
      availability: 'withdrawn' as const,
      availabilityRevision: 3,
      availabilityUpdatedAt: '2026-07-20T00:00:00.000Z',
      deletedAt: '2026-07-20T00:00:00.000Z',
      updatedAt: '2026-07-20T01:00:00.000Z',
    };

    expect(workshopPublisherReleaseHistoryItemSchemaV1.parse({
      ...item,
      futureAdditiveField: true,
    })).toEqual(item);
    expect(workshopPublisherReleaseHistoryItemSchemaV1.safeParse({
      ...item,
      deletedAt: '2026-07-20T08:00:00+08:00',
    }).success).toBe(true);
    expect(workshopPublisherReleaseHistoryItemSchemaV1.safeParse({
      ...item,
      availabilityRevision: Number.MAX_SAFE_INTEGER + 1,
    }).success).toBe(false);
    expect(workshopPublisherReleaseHistoryItemSchemaV1.safeParse({
      ...item,
      availabilityRevision: 2,
    }).success).toBe(false);
    expect(workshopPublisherReleaseHistoryItemSchemaV1.safeParse({
      ...item,
      availability: 'available',
    }).success).toBe(false);
    expect(workshopPublisherReleaseHistoryItemSchemaV1.safeParse({
      ...item,
      deletedAt: null,
    }).success).toBe(false);
    expect(workshopPublisherReleaseHistoryItemSchemaV1.safeParse({
      ...item,
      deletedAt: '2026-07-20T00:00:00.001Z',
    }).success).toBe(false);
    expect(workshopPublisherReleaseHistoryItemSchemaV1.safeParse({
      ...item,
      updatedAt: '2026-07-19T23:59:59.999Z',
    }).success).toBe(false);
  });
});
