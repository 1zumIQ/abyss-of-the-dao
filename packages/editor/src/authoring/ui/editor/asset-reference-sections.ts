import type { DraftCoordinatorSnapshot } from '../state/draft-mutation-coordinator';

/**
 * The mounted sections to reload after an image is renamed or deleted: the
 * server rewrites the README, entry and CSS references to it.
 */
export function assetReferenceSectionIds(snapshot: DraftCoordinatorSnapshot): string[] {
  return Object.keys(snapshot.sections).filter((sectionId) => (
    sectionId === 'assets'
    || sectionId === 'readme'
    || sectionId === 'style-list'
    || sectionId.startsWith('entry:')
    || sectionId.startsWith('style:')
  ));
}
