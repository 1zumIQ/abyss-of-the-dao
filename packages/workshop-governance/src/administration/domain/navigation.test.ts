import { describe, expect, it } from 'vitest';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';

import {
  workshopAdministrationNavigationAccess,
  workshopAdministrationNavigationResponseCodec,
} from './navigation';

function actor(roles: WorkshopActor['roles'], status: WorkshopActor['status'] = 'active'): WorkshopActor {
  return {
    profileId: '019b1022-8a8e-7a86-96e8-3d458ac39601',
    publisherId: `pub_v1_${'a'.repeat(32)}`,
    status,
    roles: [...roles],
  };
}

describe('administration navigation access', () => {
  it('opens every destination to an administrator', () => {
    expect(workshopAdministrationNavigationAccess(actor(['admin']))).toEqual({
      access: 'administrator',
      destinations: ['review', 'packages', 'wiki', 'card-manifests', 'publishers', 'cleanup', 'notifications'],
    });
  });

  it('opens the Review desk, Works and Wiki to a moderator', () => {
    expect(workshopAdministrationNavigationAccess(actor(['moderator']))).toEqual({
      access: 'reviewer',
      destinations: ['review', 'packages', 'wiki'],
    });
  });

  it('opens nothing to a publisher or a banned administrator', () => {
    for (const viewer of [actor([]), actor(['admin'], 'banned')]) {
      expect(workshopAdministrationNavigationAccess(viewer)).toEqual({ access: 'none', destinations: [] });
    }
  });
});

describe('administration navigation response codec', () => {
  const view = {
    access: 'reviewer' as const,
    destinations: ['review', 'packages', 'wiki'] as const,
    counts: { pendingReviews: 7, stalledCleanup: null, failedWikiRuns: null },
  };

  it('round-trips the current envelope', () => {
    const encoded = workshopAdministrationNavigationResponseCodec.encode({
      ...view,
      destinations: [...view.destinations],
    });
    expect(encoded).toEqual({ schemaVersion: 1, data: view });
    expect(workshopAdministrationNavigationResponseCodec.decode(encoded)).toEqual({ schemaVersion: 1, data: view });
  });

  it('rejects repeated destinations and counts past the read limit', () => {
    expect(workshopAdministrationNavigationResponseCodec.safeDecode({
      schemaVersion: 1,
      data: { ...view, destinations: ['review', 'review'] },
    }).success).toBe(false);
    expect(workshopAdministrationNavigationResponseCodec.safeDecode({
      schemaVersion: 1,
      data: { ...view, counts: { ...view.counts, pendingReviews: 101 } },
    }).success).toBe(false);
  });
});
