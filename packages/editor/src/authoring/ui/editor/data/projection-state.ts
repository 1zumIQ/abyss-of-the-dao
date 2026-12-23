import type {
  DraftCoordinatorSnapshot,
} from '../../state/draft-mutation-coordinator';
import { draftNavigationBlockReason } from '../../state/navigation-guard';

/** No save is pending or in flight, so a server projection of the revision describes what the author sees. */
export function isDraftProjectionSafe(
  snapshot: DraftCoordinatorSnapshot,
): boolean {
  return snapshot.activeSection === null && draftNavigationBlockReason(snapshot) === null;
}

/** Primitive selector: repeated input while already dirty must not fan out. */
export function draftProjectionRevision(
  snapshot: DraftCoordinatorSnapshot,
): number | null {
  return isDraftProjectionSafe(snapshot) ? snapshot.revision : null;
}
