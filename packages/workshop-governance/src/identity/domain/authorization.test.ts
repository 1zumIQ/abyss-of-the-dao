import { describe, expect, it } from 'vitest';

import {
  hasWorkshopPackageMutationCapability,
  hasWorkshopCapability,
  hasWorkshopReviewCapability,
  reviewableWorkshopPackageTypes,
  workshopReviewCapabilityForPackageType,
  type WorkshopActor,
  type WorkshopRole,
} from '.';

const ownerProfileId = '01890d57-02d8-7cc1-98a1-123456789abc';
const otherProfileId = '01890d57-02d8-7cc1-98a1-123456789abd';

function actor(
  roles: readonly WorkshopRole[] = [],
  status: WorkshopActor['status'] = 'active',
): WorkshopActor {
  return {
    profileId: ownerProfileId,
    publisherId: `pub_v1_${'a'.repeat(32)}`,
    status,
    roles: [...roles],
  };
}

describe('Workshop package authorization policy', () => {
  it('restricts notification management to active administrators', () => {
    expect(hasWorkshopCapability(actor(['admin']), 'manage_notifications')).toBe(true);
    expect(hasWorkshopCapability(actor(['moderator']), 'manage_notifications')).toBe(false);
    expect(hasWorkshopCapability(actor(), 'manage_notifications')).toBe(false);
    expect(hasWorkshopCapability(actor(['admin'], 'banned'), 'manage_notifications')).toBe(false);
    expect(hasWorkshopCapability(actor(['admin']), 'manage_script_review')).toBe(true);
    expect(hasWorkshopCapability(actor(['moderator']), 'manage_script_review')).toBe(false);
  });
  it('allows owners and active administrators to maintain MODs', () => {
    for (const capability of ['edit_owned_mod', 'submit_owned_mod'] as const) {
      expect(hasWorkshopPackageMutationCapability(
        actor(), 'mod', ownerProfileId, capability,
      )).toBe(true);
      expect(hasWorkshopPackageMutationCapability(
        actor(['admin']), 'mod', otherProfileId, capability,
      )).toBe(true);
      expect(hasWorkshopPackageMutationCapability(
        actor(['admin']), 'mod', null, capability,
      )).toBe(false);
      expect(hasWorkshopPackageMutationCapability(
        actor(), 'mod', otherProfileId, capability,
      )).toBe(false);
      expect(hasWorkshopPackageMutationCapability(
        actor(['moderator']), 'mod', otherProfileId, capability,
      )).toBe(false);
      expect(hasWorkshopPackageMutationCapability(
        actor(['admin'], 'banned'), 'mod', otherProfileId, capability,
      )).toBe(false);
    }
  });

  it('requires current admin authority for DLC mutations', () => {
    expect(hasWorkshopPackageMutationCapability(
      actor(['admin']),
      'dlc',
      null,
      'edit_owned_mod',
    )).toBe(true);
    expect(hasWorkshopPackageMutationCapability(
      actor(['moderator']),
      'dlc',
      null,
      'submit_owned_mod',
    )).toBe(false);
    expect(hasWorkshopPackageMutationCapability(
      actor(['admin'], 'banned'),
      'dlc',
      null,
      'edit_owned_mod',
    )).toBe(false);
  });

  it('owns the review capability mapping for every package type', () => {
    expect(workshopReviewCapabilityForPackageType('mod')).toBe('review_mod');
    expect(workshopReviewCapabilityForPackageType('dlc')).toBe('manage_dlc');
    expect(hasWorkshopReviewCapability(actor(['moderator']), 'mod')).toBe(true);
    expect(hasWorkshopReviewCapability(actor(['moderator']), 'dlc')).toBe(false);
    expect(reviewableWorkshopPackageTypes(actor([]))).toEqual([]);
    expect(reviewableWorkshopPackageTypes(actor(['moderator']))).toEqual(['mod']);
    expect(reviewableWorkshopPackageTypes(actor(['admin']))).toEqual(['mod', 'dlc']);
    expect(reviewableWorkshopPackageTypes(actor(['admin'], 'banned'))).toEqual([]);
  });
});
