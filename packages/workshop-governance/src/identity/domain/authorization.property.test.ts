import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  hasWorkshopCapability,
  hasWorkshopPackageMutationCapability,
  hasWorkshopReviewCapability,
  requireWorkshopCapability,
} from './authorization';
import {
  WorkshopIdentityError,
  type WorkshopActor,
  type WorkshopCapability,
  type WorkshopProfileStatus,
  type WorkshopRole,
} from './contracts';

const ALL_STATUSES: readonly WorkshopProfileStatus[] = ['active', 'banned'];
const ALL_ROLE_SUBSETS: readonly (readonly WorkshopRole[])[] = [
  [],
  ['moderator'],
  ['admin'],
  ['moderator', 'admin'],
];
const ALL_CAPABILITIES: readonly WorkshopCapability[] = [
  'create_mod',
  'edit_owned_mod',
  'submit_owned_mod',
  'edit_any_mod',
  'submit_any_mod',
  'review_mod',
  'moderate_packages',
  'manage_dlc',
  'manage_roles',
  'manage_cleanup',
  'manage_notifications',
  'manage_script_review',
];

function actorWith(status: WorkshopProfileStatus, roles: readonly WorkshopRole[]): WorkshopActor {
  return {
    profileId: '019b1022-8a8e-7a86-96e8-3d458ac37101',
    publisherId: `pub_v1_${'a'.repeat(32)}`,
    status,
    roles: [...roles],
  };
}

describe('exhaustive 96-state Workshop RBAC capability lattice', () => {
  it('exhaustively proves monotonicity, banned deny-all, and exact requireWorkshopCapability error codes', () => {
    let statesChecked = 0;
    const activePublisher = new Set<WorkshopCapability>();
    const activeModerator = new Set<WorkshopCapability>();
    const activeAdmin = new Set<WorkshopCapability>();

    for (const status of ALL_STATUSES) {
      for (const roles of ALL_ROLE_SUBSETS) {
        const actor = actorWith(status, roles);
        for (const capability of ALL_CAPABILITIES) {
          statesChecked += 1;
          const allowed = hasWorkshopCapability(actor, capability);

          if (status === 'banned') {
            expect(allowed).toBe(false);
            expect(() => requireWorkshopCapability(actor, capability)).toThrow(WorkshopIdentityError);
            try {
              requireWorkshopCapability(actor, capability);
            } catch (error) {
              expect((error as WorkshopIdentityError).code).toBe('PROFILE_BANNED');
            }
          } else {
            if (allowed) {
              expect(() => requireWorkshopCapability(actor, capability)).not.toThrow();
            } else {
              try {
                requireWorkshopCapability(actor, capability);
                expect.unreachable();
              } catch (error) {
                expect(error).toBeInstanceOf(WorkshopIdentityError);
                expect((error as WorkshopIdentityError).code).toBe('FORBIDDEN');
              }
            }

            if (roles.length === 0 && allowed) activePublisher.add(capability);
            if (roles.length === 1 && roles[0] === 'moderator' && allowed) activeModerator.add(capability);
            if (roles.includes('admin')) {
              expect(allowed).toBe(true);
              activeAdmin.add(capability);
            }
          }
        }
      }
    }

    expect(statesChecked).toBe(96);
    for (const cap of activePublisher) expect(activeModerator.has(cap)).toBe(true);
    for (const cap of activeModerator) expect(activeAdmin.has(cap)).toBe(true);
    expect(activeAdmin.size).toBe(ALL_CAPABILITIES.length);
  });

  it('proves ownership isolation and DLC/MOD package mutation & review invariants across all actor configurations', () => {
    const otherProfileId = '019b1022-8a8e-7a86-96e8-3d458ac37999';
    fc.assert(
      fc.property(
        fc.constantFrom(...ALL_STATUSES),
        fc.constantFrom(...ALL_ROLE_SUBSETS),
        fc.constantFrom<'dlc' | 'mod'>('dlc', 'mod'),
        fc.constantFrom<string | null>(null, '019b1022-8a8e-7a86-96e8-3d458ac37101', otherProfileId),
        fc.constantFrom<'edit_owned_mod' | 'submit_owned_mod'>('edit_owned_mod', 'submit_owned_mod'),
        (status, roles, packageType, ownerProfileId, ownedOp) => {
          const actor = actorWith(status, roles);
          const canMutate = hasWorkshopPackageMutationCapability(actor, packageType, ownerProfileId, ownedOp);
          const canReview = hasWorkshopReviewCapability(actor, packageType);

          if (status === 'banned') {
            expect(canMutate).toBe(false);
            expect(canReview).toBe(false);
            return;
          }
          if (packageType === 'dlc') {
            expect(canMutate).toBe(roles.includes('admin'));
            expect(canReview).toBe(roles.includes('admin'));
            return;
          }
          if (ownerProfileId === null) {
            expect(canMutate).toBe(false);
          } else if (ownerProfileId === actor.profileId) {
            expect(canMutate).toBe(true);
          } else {
            expect(canMutate).toBe(roles.includes('admin'));
          }
          expect(canReview).toBe(roles.includes('moderator') || roles.includes('admin'));
        },
      ),
      { numRuns: 200, seed: 20261219 },
    );
  });
});
