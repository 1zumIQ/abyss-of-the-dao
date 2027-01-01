import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';
import { storedSubmissionContentDataSchema } from '@daoyuan/domain/submission/content';
import { createBlankAuthoringDraft } from '@daoyuan/editor/domain/blank-draft';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';

import type { CurrentDraftSource } from '../current-draft-source';

const profileId = '01890d57-02d8-7cc1-98a1-123456789ab3';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.weather`;

export const owner: WorkshopActor = { profileId, publisherId, status: 'active', roles: [] };
export const otherAuthor: WorkshopActor = { ...owner, profileId: '01890d57-02d8-7cc1-98a1-123456789ab4' };

export const entryId = (index: number) => `entry_01890d57-02d8-7cc1-98a1-${index.toString(16).padStart(12, '0')}`;
export const entryIds = (from: number, to: number) => Array.from({ length: to - from }, (_, index) => entryId(from + index));

export const lore = (localId: number, content: string, fields: Partial<ReturnType<typeof createDymodTestWorldbook>> = {}) => ({
  type: 'worldbook', operation: 'add',
  content: {
    displayName: `Lore ${localId}`, images: [],
    worldbook: { ...createDymodTestWorldbook(), id: localId, comment: `Lore ${localId}`, content, ...fields },
  },
});

/** Entries by ID, as a test writes them. */
export type FixtureEntries = Readonly<Record<string, unknown>>;

/** A Draft at revision 3 with `saved` entries, on a 1.0.0 release with `published` ones. */
export function comparedDraft(saved: FixtureEntries, published: FixtureEntries | null) {
  const blank = createBlankAuthoringDraft('Weather');
  const ordered = (entries: FixtureEntries, type: string) => Object.entries(entries)
    .filter(([, entry]) => (entry as { type: string }).type === type && (entry as { operation: string }).operation === 'add')
    .map(([id]) => id);
  const content = (entries: FixtureEntries) => ({
    ...blank, summary: 'A test package', dependencies: { 'daoyuan.core': '^5.2.0' } as Record<string, string>, entries,
    ordering: { ...blank.ordering, worldbookOrder: ordered(entries, 'worldbook'), regexOrder: ordered(entries, 'regex') },
  });
  const source = {
    draftId: '01890d57-02d8-7cc1-98a1-123456789ab1', revision: 3, packageRecordId: '01890d57-02d8-7cc1-98a1-123456789ab2',
    packageId, packageType: 'mod', ownerProfileId: profileId,
    baseReleaseId: published && '01890d57-02d8-7cc1-98a1-123456789ab7', draft: { ...content(saved), version: '1.1.0' },
  } as CurrentDraftSource;
  return {
    source,
    /** The verified release, decoded only by the tests that read it. */
    baseline() {
      const { version: _, displayName, ...rest } = content(published!);
      return {
        content: storedSubmissionContentDataSchema.parse({
          ...rest, package: { type: 'mod', id: packageId, name: packageId.slice(4), publisherId, version: '1.0.0', displayName },
        }),
      };
    },
  };
}
