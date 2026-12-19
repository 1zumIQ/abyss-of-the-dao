import { workshopContainsPattern } from '@daoyuan/database/workshop/contract';
import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  WORKSHOP_ADMIN_SEARCH_MAX_CHARS,
  grantWorkshopPublisherRoleCommandSchemaV1,
  listWorkshopPublishersQuerySchemaV1,
  setWorkshopPublisherStatusCommandSchemaV1,
  workshopAdminSearchSchemaV1,
  workshopPublisherAdministrationAuditCodec,
  workshopPublisherDetailReadModelSchemaV1,
  workshopPublisherPunishmentHistoryResponseSchemaV1,
  workshopPublisherRoleHistoryResponseSchemaV1,
  workshopPublisherWorkSchemaV1,
  workshopPublisherSummarySchemaV1,
  type WorkshopPublisherAdministrationAuditDataV1,
} from './administration';

const mutationId = '01890d57-02d8-7cc1-98a1-123456789abc';
const publisherId = `pub_v1_${'a'.repeat(32)}`;

const statusCommand = {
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

const statusAudit: WorkshopPublisherAdministrationAuditDataV1 = {
  action: 'status_changed' as const,
  mutationId,
  publisherId,
  reason: 'Repeated publication policy violations',
  before: { securityRevision: 0, status: 'active', roles: ['moderator'] },
  after: { securityRevision: 1, status: 'banned', roles: ['moderator'] },
};

const publishedWork = {
  packageRecordId: '0198a111-2222-7333-8444-555555555560',
  packageId: `mod:${publisherId}.snow`,
  packageType: 'mod' as const,
  title: '青云宗扩展',
  latestVersion: '1.0.0',
  releaseCount: 3,
  lastPublishedAt: '2026-07-19T00:00:00.000Z',
  availability: 'withdrawn' as const,
  availabilityRevision: 3,
  availabilityUpdatedAt: '2026-07-20T00:00:00.000Z',
};

describe('Workshop publisher administration contracts', () => {
  it('accepts a versioned V1 status command and strips client additions', () => {
    expect(setWorkshopPublisherStatusCommandSchemaV1.parse(statusCommand)).toEqual(statusCommand);
    expect(setWorkshopPublisherStatusCommandSchemaV1.parse({
      ...statusCommand,
      data: { ...statusCommand.data, trustedByClient: true },
    })).toEqual(statusCommand);
  });

  it.each([
    ['a future schema version', { ...statusCommand, schemaVersion: 2 }],
    ['an unnormalized reason',
      { ...statusCommand, data: { ...statusCommand.data, reason: ' surrounding whitespace ' } }],
    ['a status equal to the expected status',
      { ...statusCommand, data: { ...statusCommand.data, status: 'active' } }],
  ])('rejects a status command with %s', (_case, command) => {
    expect(setWorkshopPublisherStatusCommandSchemaV1.safeParse(command).success).toBe(false);
  });

  it.each([
    [false, true],
    [true, false],
  ])('binds a grant to expected assignment %s (accepted: %s)', (expectedAssigned, accepted) => {
    expect(grantWorkshopPublisherRoleCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: {
        mutationId,
        publisherId,
        expectedSecurityRevision: 0,
        action: 'grant',
        role: 'moderator',
        expectedAssigned,
        reason: 'Assign moderation coverage',
      },
    }).success).toBe(accepted);
  });

  it('encodes audit transitions and strips same-version additions', () => {
    expect(workshopPublisherAdministrationAuditCodec.encode(statusAudit)).toEqual({
      schemaVersion: 1,
      data: statusAudit,
    });
    expect(workshopPublisherAdministrationAuditCodec.decode({
      schemaVersion: 1,
      data: { ...statusAudit, hiddenSubject: 'discord-subject' },
    })).toEqual({ schemaVersion: 1, data: statusAudit });
  });

  it.each([
    ['a future schema version', 2, statusAudit],
    ['a security revision jump', 1,
      { ...statusAudit, after: { ...statusAudit.after, securityRevision: 2 } }],
  ])('fails closed on an audit with %s', (_case, schemaVersion, data) => {
    expect(workshopPublisherAdministrationAuditCodec.safeDecode({ schemaVersion, data }).success)
      .toBe(false);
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
    expect(workshopAdminSearchSchemaV1.parse('  Café \n  Studio ')).toBe('Café Studio');
    expect(workshopAdminSearchSchemaV1.parse('   ')).toBe('');
    expect(workshopAdminSearchSchemaV1.safeParse('a'.repeat(WORKSHOP_ADMIN_SEARCH_MAX_CHARS)).success)
      .toBe(true);
    expect(listWorkshopPublishersQuerySchemaV1.parse({})).toMatchObject({ search: '' });
    expect(workshopContainsPattern('50%_off\\')).toBe('%50\\%\\_off\\\\%');
  });

  it.each([
    ['text over the character bound', 'a'.repeat(WORKSHOP_ADMIN_SEARCH_MAX_CHARS + 1)],
    ['a lone surrogate', '\uD800'],
  ])('rejects list search %s', (_case, search) => {
    expect(workshopAdminSearchSchemaV1.safeParse(search).success).toBe(false);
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

  it('names one published work with the availability token its moderation needs', () => {
    expect(workshopPublisherWorkSchemaV1.parse(publishedWork)).toEqual(publishedWork);
  });

  it.each([
    ['an availability revision of the wrong parity', { availabilityRevision: 2 }],
    ['a DLC type on a mod package identity', { packageType: 'dlc' }],
    ['no releases', { releaseCount: 0 }],
  ])('rejects a published work with %s', (_case, patch) => {
    expect(workshopPublisherWorkSchemaV1.safeParse({ ...publishedWork, ...patch }).success)
      .toBe(false);
  });

  it('rejects the shipped history bytes that named operators by publisher ID only', () => {
    // Shipped v1 page projections; they change in place and an open page refreshes.
    const shippedPunishments = JSON.parse(`{"schemaVersion":1,"data":{"publisherId":"${publisherId}","securityRevision":1,"items":[{"eventId":"${mutationId}","actorPublisherId":"pub_v1_${'b'.repeat(32)}","previousStatus":"active","nextStatus":"banned","reason":"Spam","occurredAt":"2026-07-20T00:00:00.000Z"}],"nextCursor":null}}`);
    const shippedRoles = JSON.parse(`{"schemaVersion":1,"data":{"publisherId":"${publisherId}","securityRevision":1,"currentRoles":["moderator"],"items":[{"eventId":"${mutationId}","actorPublisherId":null,"action":"granted","role":"moderator","reason":"Privileged CLI role grant","beforeRoles":[],"afterRoles":["moderator"],"occurredAt":"2026-07-20T00:00:00.000Z"}],"nextCursor":null}}`);

    expect(workshopPublisherPunishmentHistoryResponseSchemaV1.safeParse(shippedPunishments).success)
      .toBe(false);
    expect(workshopPublisherRoleHistoryResponseSchemaV1.safeParse(shippedRoles).success)
      .toBe(false);

    const actor = { publisherId: `pub_v1_${'b'.repeat(32)}`, displayName: '白泽', username: 'baize' };
    const { actorPublisherId: _punishmentActor, ...punishment } = shippedPunishments.data.items[0];
    expect(workshopPublisherPunishmentHistoryResponseSchemaV1.parse({
      ...shippedPunishments,
      data: { ...shippedPunishments.data, items: [{ ...punishment, actor }] },
    }).data.items[0]?.actor).toEqual(actor);
    const { actorPublisherId: _roleActor, ...role } = shippedRoles.data.items[0];
    expect(workshopPublisherRoleHistoryResponseSchemaV1.parse({
      ...shippedRoles,
      data: { ...shippedRoles.data, items: [{ ...role, actor: null }] },
    }).data.items[0]?.actor).toBeNull();
  });
});
