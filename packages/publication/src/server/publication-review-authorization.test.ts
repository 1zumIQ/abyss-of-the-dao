import { describe, expect, it } from 'vitest';

import type {
  WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';

import {
  requirePublicationReviewAccess,
} from './publication-review-authorization';

const baseActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789abc',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
} as const;

function actor(roles: WorkshopActor['roles']): WorkshopActor {
  return { ...baseActor, roles };
}

describe('publication review authorization', () => {
  it('allows moderators to retry MOD publications', () => {
    expect(() => requirePublicationReviewAccess(
      actor(['moderator']),
      `mod:pub_v1_${'a'.repeat(32)}.snow`,
    )).not.toThrow();
  });

  it('masks DLC publications from moderators', () => {
    expect(() => requirePublicationReviewAccess(
      actor(['moderator']),
      'dlc:daoyuan.snow',
    )).toThrow(expect.objectContaining({
      code: 'PUBLICATION_NOT_FOUND',
      failure: expect.objectContaining({
        classification: 'publication_terminated',
        retryable: false,
      }),
    }));
  });

  it('allows active administrators but rejects inactive administrators', () => {
    expect(() => requirePublicationReviewAccess(
      actor(['admin']),
      'dlc:daoyuan.snow',
    )).not.toThrow();
    expect(() => requirePublicationReviewAccess(
      { ...actor(['admin']), status: 'banned' },
      `mod:pub_v1_${'a'.repeat(32)}.snow`,
    )).toThrow(expect.objectContaining({ code: 'PUBLICATION_NOT_FOUND' }));
  });

  it('masks a package ID outside the Workshop grammar from administrators', () => {
    expect(() => requirePublicationReviewAccess(
      actor(['admin']),
      'mod:pub_v1_example.snow',
    )).toThrow(expect.objectContaining({ code: 'PUBLICATION_NOT_FOUND' }));
  });
});
