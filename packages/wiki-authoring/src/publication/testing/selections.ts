import 'server-only';

import { wikiEntryDocumentCodec, type WikiCharacterExtras, type WikiEntryDocument } from '@daoyuan/content/wiki-dataset';
import type { WikiCharacterFacets } from '@daoyuan/content/wiki-dataset/character-facets';

import type { WikiSelectedEntry } from '../projection';

const testReleaseId = '0198c0de-0000-7000-8000-0000000000aa';

function testEntryId(index: number): string {
  return `0198c0de-0000-7000-8000-${String(index).padStart(12, '0')}`;
}

/**
 * A listed Workshop selection whose document describes it: a Lore entry, or
 * a character with `character`'s facets and extras.
 */
export function selectedEntry(
  index: number,
  overrides: Partial<WikiSelectedEntry> & Readonly<{
    body?: string;
    summary?: string;
    images?: WikiEntryDocument['images'];
    character?: Readonly<{ facets: WikiCharacterFacets; extras?: WikiCharacterExtras }>;
  }> = {},
): WikiSelectedEntry {
  const entryId = testEntryId(index);
  const { body = `Body ${index}`, summary = '', images = [], character, ...rest } = overrides;
  const text = {
    id: `workshop:${entryId}`,
    title: `Entry ${index}`,
    aliases: [],
    keywords: [],
    summary,
    body,
    images,
    sources: [{ kind: 'workshop' as const, releaseId: testReleaseId, entryId, version: '1.0.0' }],
  };
  return {
    entryId,
    revisionId: `0198c0de-1111-7000-8000-${String(index).padStart(12, '0')}`,
    sourceReleaseId: testReleaseId,
    packageId: 'dlc:daoyuan.pack',
    packageTitle: 'Pack',
    document: wikiEntryDocumentCodec.encode(character === undefined
      ? { ...text, kind: 'lore', category: 'places' }
      : { ...text, kind: 'character', ...character }),
    ...rest,
  };
}
