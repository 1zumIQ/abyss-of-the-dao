import { describe, expect, it } from '@jest/globals';

import {
  hasWorkshopCapability,
  requireWorkshopCapability,
  workshopActorSchema,
  workshopSecurityAuditCodec,
  WorkshopIdentityError,
} from '@/modules/identity/domain';

const profileId = '01890d57-02d8-7cc1-98a1-123456789abc';
const publisherId = `pub_v1_${'a'.repeat(32)}`;

describe('Workshop identity and RBAC contracts', () => {
  it('keeps default publisher, moderator and admin capabilities explicit', () => {
    const publisher = workshopActorSchema.parse({
      profileId,
      publisherId,
      status: 'active',
      roles: [],
    });
    expect(hasWorkshopCapability(publisher, 'create_mod')).toBe(true);
    expect(hasWorkshopCapability(publisher, 'review_mod')).toBe(false);
    expect(hasWorkshopCapability({ ...publisher, roles: ['moderator'] }, 'review_mod')).toBe(true);
    expect(hasWorkshopCapability({ ...publisher, roles: ['moderator'] }, 'manage_dlc')).toBe(false);
    expect(hasWorkshopCapability({ ...publisher, roles: ['admin'] }, 'manage_dlc')).toBe(true);
  });

  it('makes banned the total Workshop mutation gate without deleting roles', () => {
    const actor = workshopActorSchema.parse({
      profileId,
      publisherId,
      status: 'banned',
      roles: ['admin'],
    });
    expect(hasWorkshopCapability(actor, 'manage_roles')).toBe(false);
    let failure: unknown;
    try {
      requireWorkshopCapability(actor, 'create_mod');
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(WorkshopIdentityError);
    expect(failure).toMatchObject({ code: 'PROFILE_BANNED' });
  });

  it('uses a versioned audit envelope and rejects future versions', () => {
    const data = {
      action: 'bootstrap_admin' as const,
      role: 'admin' as const,
      roleGrantId: '01890d57-02d8-7cc1-98a1-123456789abd',
      subjectProfileId: profileId,
    };
    expect(workshopSecurityAuditCodec.encode(data)).toEqual({ schemaVersion: 1, data });
    expect(workshopSecurityAuditCodec.decode({
      schemaVersion: 1,
      extension: true,
      data: { ...data, extension: true },
    })).toEqual({ schemaVersion: 1, data });
    expect(workshopSecurityAuditCodec.safeDecode({ schemaVersion: 2, data }).success).toBe(false);
  });
});
