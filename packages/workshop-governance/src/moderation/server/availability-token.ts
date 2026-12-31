import 'server-only';

import {
  representsSameInstant,
} from '@daoyuan/workshop-governance/moderation/domain';

type AvailabilityToken = Readonly<{
  availability: string;
  availabilityRevision: number;
  availabilityUpdatedAt: string;
}>;

/** Whether a package or release still holds the availability its command was issued against. */
export function matchesExpectedAvailability(
  state: AvailabilityToken,
  command: Readonly<{
    expectedAvailability: string;
    expectedAvailabilityRevision: number;
    expectedAvailabilityUpdatedAt: string;
  }>,
): boolean {
  return state.availability === command.expectedAvailability
    && state.availabilityRevision === command.expectedAvailabilityRevision
    && representsSameInstant(state.availabilityUpdatedAt, command.expectedAvailabilityUpdatedAt);
}

/** The revision after a transition, or null when it has no safe successor. */
export function nextAvailabilityRevision(current: number): number | null {
  const next = current + 1;
  return Number.isSafeInteger(next) ? next : null;
}
