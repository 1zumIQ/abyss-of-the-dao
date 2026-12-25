import { WORKSHOP_PACKAGE_TYPES } from '@daoyuan/content/workshop-identity';
import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import {
  hasWorkshopCapability,
  hasWorkshopReviewCapability,
  type WorkshopActor,
  type WorkshopCapability,
} from '@daoyuan/workshop-governance/identity/domain';

export const WorkshopAdministrationNavigationSchemaVersion = 1 as const;

/**
 * Queue counts stop here; the rail shows a larger queue as "99+", so a count never scans a whole
 * table to say how long a queue is.
 */
export const WORKSHOP_ADMINISTRATION_NAVIGATION_COUNT_LIMIT = 100;

/** Every destination of the management rail, review desk included. */
export const workshopAdministrationDestinationSchema = z.enum([
  'review',
  'packages',
  'wiki',
  'card-manifests',
  'publishers',
  'cleanup',
  'notifications',
]);

export type WorkshopAdministrationDestination = z.infer<
  typeof workshopAdministrationDestinationSchema
>;

/**
 * How much of management the viewer's account opens: everything, the moderation pages a reviewer's
 * capabilities cover, or nothing. Pages word a refusal by it.
 */
export const workshopAdministrationAccessSchema = z.enum(['administrator', 'reviewer', 'none']);

export type WorkshopAdministrationAccess = z.infer<typeof workshopAdministrationAccessSchema>;

const navigationCountSchema = z.number().int().nonnegative()
  .max(WORKSHOP_ADMINISTRATION_NAVIGATION_COUNT_LIMIT);

/**
 * The rail's read: the destinations the viewer may open and the queues waiting on them. A count is
 * null when the viewer cannot open its destination or nothing records it yet.
 */
export const workshopAdministrationNavigationViewSchemaV1 = z.object({
  access: workshopAdministrationAccessSchema,
  destinations: z.array(workshopAdministrationDestinationSchema)
    .max(workshopAdministrationDestinationSchema.options.length)
    .refine((destinations) => new Set(destinations).size === destinations.length, {
      message: 'Navigation destinations must be unique',
    }),
  counts: z.object({
    /** Submissions waiting on the Review desk, of the package types the viewer reviews. */
    pendingReviews: navigationCountSchema.nullable(),
    /** Stalled items across the cleanup lanes. */
    stalledCleanup: navigationCountSchema.nullable(),
    /** Wiki generation runs of the last week that ended with failures nobody has retried. */
    failedWikiRuns: navigationCountSchema.nullable(),
  }),
});

export type WorkshopAdministrationNavigationViewV1 = z.infer<
  typeof workshopAdministrationNavigationViewSchemaV1
>;

/**
 * A first-party page projection: it changes in place with the rail, and an open page refreshes on
 * a version mismatch (schema evolution §2.1).
 */
export const workshopAdministrationNavigationResponseCodec =
  createCurrentVersionedEnvelopeCodec({
    schemaVersion: WorkshopAdministrationNavigationSchemaVersion,
    dataSchema: workshopAdministrationNavigationViewSchemaV1,
  });

/** The capability each administration destination's reads require; the review desk is per type. */
const destinationCapabilities = Object.freeze({
  packages: 'moderate_packages',
  wiki: 'moderate_packages',
  'card-manifests': 'manage_dlc',
  publishers: 'manage_roles',
  cleanup: 'manage_cleanup',
  notifications: 'manage_notifications',
} as const satisfies Record<Exclude<WorkshopAdministrationDestination, 'review'>, WorkshopCapability>);

/** The capability a destination's page and API guards check. */
export function workshopAdministrationDestinationCapability(
  destination: keyof typeof destinationCapabilities,
): WorkshopCapability {
  return destinationCapabilities[destination];
}

/** Whether the viewer may open a destination, by the capability its pages check. */
export function canOpenWorkshopAdministrationDestination(
  actor: Pick<WorkshopActor, 'roles' | 'status'>,
  destination: WorkshopAdministrationDestination,
): boolean {
  if (destination === 'review') {
    return WORKSHOP_PACKAGE_TYPES.some((packageType) => hasWorkshopReviewCapability(actor, packageType));
  }
  return hasWorkshopCapability(actor, destinationCapabilities[destination]);
}

/** Whether a reviewer's capabilities open a destination; the others are for administrators. */
export function canReviewersOpenWorkshopAdministrationDestination(
  destination: WorkshopAdministrationDestination,
): boolean {
  return canOpenWorkshopAdministrationDestination({ status: 'active', roles: ['moderator'] }, destination);
}

/** The destinations the viewer may open, in rail order, and the access level they amount to. */
export function workshopAdministrationNavigationAccess(actor: WorkshopActor): Readonly<{
  access: WorkshopAdministrationAccess;
  destinations: readonly WorkshopAdministrationDestination[];
}> {
  const destinations = workshopAdministrationDestinationSchema.options.filter((destination) => (
    canOpenWorkshopAdministrationDestination(actor, destination)
  ));
  const access: WorkshopAdministrationAccess = destinations.length === 0
    ? 'none'
    : destinations.length === workshopAdministrationDestinationSchema.options.length
      ? 'administrator'
      : 'reviewer';
  return Object.freeze({ access, destinations });
}
