import type {
  DraftCoordinatorSnapshot,
} from '../../state/draft-mutation-coordinator';

const UNSAFE_PROJECTION_STATES = new Set([
  'dirty',
  'saving',
  'reconciling',
  'conflict',
]);

export function isDraftProjectionSafe(
  snapshot: DraftCoordinatorSnapshot,
): boolean {
  return !snapshot.blocked
    && snapshot.activeSection === null
    && Object.values(snapshot.sections).every((section) => (
      section.generation === section.savedGeneration
      && !UNSAFE_PROJECTION_STATES.has(section.state)
    ));
}

/** Primitive selector: repeated input while already dirty must not fan out. */
export function draftProjectionRevision(
  snapshot: DraftCoordinatorSnapshot,
): number | null {
  return isDraftProjectionSafe(snapshot) ? snapshot.revision : null;
}
