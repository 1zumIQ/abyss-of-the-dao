import type { DraftCoordinatorSnapshot } from './draft-mutation-coordinator';

export type DraftNavigationBlockReason = 'dirty' | 'saving' | 'conflict';

/** Returns the stable destination key of a cancelable, replayable traversal. */
export function draftTraverseNavigationKey(event: Readonly<{
  navigationType: string;
  cancelable: boolean;
  canIntercept: boolean;
  destination: Readonly<{
    sameDocument: boolean;
    key: string;
  }>;
}>): string | null {
  if (
    event.navigationType !== 'traverse'
    || !event.cancelable
    || !event.canIntercept
    || !event.destination.sameDocument
    || event.destination.key.length === 0
  ) return null;
  return event.destination.key;
}

export function draftNavigationBlockReason(
  snapshot: DraftCoordinatorSnapshot,
): DraftNavigationBlockReason | null {
  if (
    snapshot.blocked
    || Object.values(snapshot.sections).some(({ state }) => state === 'conflict')
  ) return 'conflict';
  if (Object.values(snapshot.sections).some(({ state }) => (
    state === 'saving' || state === 'reconciling'
  ))) return 'saving';
  if (Object.values(snapshot.sections).some((section) => (
    section.generation !== section.savedGeneration || section.state === 'dirty'
  ))) return 'dirty';
  return null;
}

export function draftPendingSaveSectionIds(
  snapshot: DraftCoordinatorSnapshot,
): readonly string[] {
  return Object.entries(snapshot.sections)
    .filter(([, section]) => (
      section.generation !== section.savedGeneration
      || section.state === 'saving'
      || section.state === 'reconciling'
      || section.state === 'error'
    ))
    .map(([sectionId]) => sectionId);
}
