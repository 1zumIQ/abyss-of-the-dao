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

const modPackageId = `mod:pub_v1_${'a'.repeat(32)}.snow`;

describe('publication review authorization', () => {
  it.each([
    ['moderators to retry MOD publications', actor(['moderator']), modPackageId],
    ['active administrators to retry DLC publications', actor(['admin']), 'dlc:daoyuan.snow'],
  ] as const)('allows %s', (_name, reviewer, packageId) => {
    expect(() => requirePublicationReviewAccess(reviewer, packageId)).not.toThrow();
  });

  it.each([
    ['DLC publications from moderators', actor(['moderator']), 'dlc:daoyuan.snow'],
    ['every publication from inactive administrators', { ...actor(['admin']), status: 'banned' }, modPackageId],
    ['a publication whose package ID names no package type', actor(['admin']), 'daoyuan.snow'],
  ] as const)('masks %s', (_name, reviewer, packageId) => {
    expect(() => requirePublicationReviewAccess(reviewer, packageId)).toThrow(expect.objectContaining({
      code: 'PUBLICATION_NOT_FOUND',
      failure: expect.objectContaining({
        classification: 'publication_terminated',
        retryable: false,
      }),
    }));
  });
});
