import {
  WorkshopIdentityError,
  type WorkshopActor,
  type WorkshopCapability,
} from './contracts';
import { WORKSHOP_PACKAGE_TYPES, type WorkshopPackageType } from '@daoyuan/content/workshop-identity';

const defaultPublisherCapabilities = new Set<WorkshopCapability>([
  'create_mod',
  'edit_owned_mod',
  'submit_owned_mod',
]);

const moderatorCapabilities = new Set<WorkshopCapability>([
  ...defaultPublisherCapabilities,
  'review_mod',
  'moderate_packages',
]);

type WorkshopOwnedModMutationCapability = Extract<
  WorkshopCapability,
  'edit_owned_mod' | 'submit_owned_mod'
>;

const reviewCapabilityByPackageType = Object.freeze({
  dlc: 'manage_dlc',
  mod: 'review_mod',
} as const satisfies Record<WorkshopPackageType, WorkshopCapability>);

export function hasWorkshopCapability(
  actor: Pick<WorkshopActor, 'roles' | 'status'>,
  capability: WorkshopCapability,
): boolean {
  if (actor.status !== 'active') return false;
  if (actor.roles.includes('admin')) return true;
  if (actor.roles.includes('moderator')) return moderatorCapabilities.has(capability);
  return defaultPublisherCapabilities.has(capability);
}

/**
 * Applies the Workshop package ownership rule together with the operation's
 * current-role capability. Cross-author MOD maintenance requires the explicit
 * administrator capability; package and resource ownership never changes.
 */
export function hasWorkshopPackageMutationCapability(
  actor: WorkshopActor,
  packageType: WorkshopPackageType,
  ownerProfileId: string | null,
  ownedModCapability: WorkshopOwnedModMutationCapability,
): boolean {
  if (packageType === 'dlc') return hasWorkshopCapability(actor, 'manage_dlc');
  if (ownerProfileId === null) return false;
  if (ownerProfileId === actor.profileId) {
    return hasWorkshopCapability(actor, ownedModCapability);
  }
  return hasWorkshopCapability(actor, ownedModCapability === 'edit_owned_mod'
    ? 'edit_any_mod'
    : 'submit_any_mod');
}

export function workshopReviewCapabilityForPackageType(
  packageType: WorkshopPackageType,
): WorkshopCapability {
  return reviewCapabilityByPackageType[packageType];
}

export function hasWorkshopReviewCapability(
  actor: Pick<WorkshopActor, 'roles' | 'status'>,
  packageType: WorkshopPackageType,
): boolean {
  return hasWorkshopCapability(
    actor,
    workshopReviewCapabilityForPackageType(packageType),
  );
}

/** The package types the actor may review, in canonical order. */
export function reviewableWorkshopPackageTypes(actor: WorkshopActor): readonly WorkshopPackageType[] {
  return WORKSHOP_PACKAGE_TYPES.filter((packageType) => hasWorkshopReviewCapability(actor, packageType));
}

export function requireWorkshopCapability(
  actor: WorkshopActor,
  capability: WorkshopCapability,
): void {
  if (actor.status !== 'active') {
    throw new WorkshopIdentityError(
      'PROFILE_BANNED',
      'The Workshop publisher profile is not active',
    );
  }
  if (!hasWorkshopCapability(actor, capability)) {
    throw new WorkshopIdentityError(
      'FORBIDDEN',
      'The Workshop publisher does not have the required capability',
    );
  }
}
