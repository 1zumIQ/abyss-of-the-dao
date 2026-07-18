import {
  WorkshopIdentityError,
  type WorkshopActor,
  type WorkshopCapability,
} from './contracts';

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

export function hasWorkshopCapability(
  actor: WorkshopActor,
  capability: WorkshopCapability,
): boolean {
  if (actor.status !== 'active') return false;
  if (actor.roles.includes('admin')) return true;
  if (actor.roles.includes('moderator')) return moderatorCapabilities.has(capability);
  return defaultPublisherCapabilities.has(capability);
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
