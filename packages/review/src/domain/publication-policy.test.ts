import { describe, expect, it } from 'vitest';

import {
  WorkshopIdentityError,
  workshopActorSchema,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';

import { requirePublicationRetryCapability } from './publication-policy';

const profileId = '01890d57-02d8-7cc1-98a1-123456789abc';
const publisherId = `pub_v1_${'a'.repeat(32)}`;

function actor(
  roles: WorkshopActor['roles'],
  status: WorkshopActor['status'] = 'active',
): WorkshopActor {
  return workshopActorSchema.parse({ profileId, publisherId, roles, status });
}

describe('publication retry capability policy', () => {
  it('maps MOD retries to review_mod and DLC retries to manage_dlc', () => {
    expect(requirePublicationRetryCapability(actor(['moderator']), 'mod')).toBe('review_mod');
    expect(requirePublicationRetryCapability(actor(['admin']), 'mod')).toBe('review_mod');
    expect(requirePublicationRetryCapability(actor(['admin']), 'dlc')).toBe('manage_dlc');
  });

  it('rejects publishers for MOD and moderators for DLC', () => {
    expect(() => requirePublicationRetryCapability(actor([]), 'mod')).toThrow(
      expect.objectContaining({ code: 'FORBIDDEN' }),
    );
    expect(() => requirePublicationRetryCapability(actor(['moderator']), 'dlc')).toThrow(
      expect.objectContaining({ code: 'FORBIDDEN' }),
    );
  });

  it.each(['mod', 'dlc'] as const)('fails closed for banned %s retry actors', (packageType) => {
    expect(() => requirePublicationRetryCapability(
      actor(['admin'], 'banned'),
      packageType,
    )).toThrow(expect.objectContaining({ code: 'PROFILE_BANNED' }));
  });

  it('rejects unknown package types at the domain boundary', () => {
    expect(() => requirePublicationRetryCapability(
      actor(['admin']),
      'plugin' as never,
    )).toThrow();
  });

  it('uses the identity error contract for authorization failures', () => {
    expect(() => requirePublicationRetryCapability(actor([]), 'mod'))
      .toThrow(WorkshopIdentityError);
  });
});
