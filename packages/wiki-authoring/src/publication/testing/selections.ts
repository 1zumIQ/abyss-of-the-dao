import 'server-only';

import { wikiEntryDocumentCodec } from '@daoyuan/content/wiki-dataset';

import type { WikiSelectedEntry } from '../projection';

const testReleaseId = '0198c0de-0000-7000-8000-0000000000aa';

function testEntryId(index: number): string {
  return `0198c0de-0000-7000-8000-${String(index).padStart(12, '0')}`;
}

/** A listed Workshop Lore selection whose document describes it. */
export function selectedEntry(
  index: number,
  overrides: Partial<WikiSelectedEntry> & Readonly<{ body?: string }> = {},
): WikiSelectedEntry {
  const entryId = testEntryId(index);
  const { body = `Body ${index}`, ...rest } = overrides;
  return {
    entryId,
    revisionId: `0198c0de-1111-7000-8000-${String(index).padStart(12, '0')}`,
    sourceReleaseId: testReleaseId,
    packageId: 'dlc:daoyuan.pack',
    packageTitle: 'Pack',
    document: wikiEntryDocumentCodec.encode({
      id: `workshop:${entryId}`,
      kind: 'lore',
      title: `Entry ${index}`,
      aliases: [],
      keywords: [],
      summary: '',
      body,
      images: [],
      sources: [{ kind: 'workshop', releaseId: testReleaseId, entryId, version: '1.0.0' }],
      category: 'places',
    }),
    ...rest,
  };
}
