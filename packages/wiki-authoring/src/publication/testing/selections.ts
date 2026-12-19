import 'server-only';

import { createHash } from 'node:crypto';

import { wikiEntryDocumentCodec, type WikiCharacterExtras, type WikiEntryDocument } from '@daoyuan/content/wiki-dataset';
import type { WikiCharacterFacets } from '@daoyuan/content/wiki-dataset/character-facets';

import type { WikiPublicationSelections, WikiSelectedEntry, WikiSelectedRevision } from '../projection';
import type { WikiPublicationSelectionReaders } from '../publish';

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
    aliases?: string[];
    keywords?: string[];
    images?: WikiEntryDocument['images'];
    character?: Readonly<{ facets: WikiCharacterFacets; extras?: WikiCharacterExtras }>;
    /** The release the document is written from; 1.0.0 of the test release by default. */
    release?: Readonly<{ releaseId: string; version: string }>;
  }> = {},
): WikiSelectedEntry {
  const entryId = testEntryId(index);
  const {
    body = `Body ${index}`, summary = '', aliases = [], keywords = [], images = [], character,
    release = { releaseId: testReleaseId, version: '1.0.0' }, ...rest
  } = overrides;
  const text = {
    id: `workshop:${entryId}`,
    title: `Entry ${index}`,
    aliases,
    keywords,
    summary,
    body,
    images,
    sources: [{ kind: 'workshop' as const, ...release, entryId }],
  };
  return {
    entryId,
    revisionId: `0198c0de-1111-7000-8000-${String(index).padStart(12, '0')}`,
    sourceReleaseId: release.releaseId,
    packageId: 'dlc:daoyuan.pack',
    packageTitle: 'Pack',
    editions: [],
    document: wikiEntryDocumentCodec.encode(character === undefined
      ? { ...text, kind: 'lore', category: 'places' }
      : { ...text, kind: 'character', ...character }),
    ...rest,
  };
}

/** The revision of entry `index` written from an earlier release, as an edition of it. */
export function selectedEdition(index: number, version: string, body: string): WikiSelectedRevision {
  const releaseId = `0198c0de-0000-7000-8000-${sha(version)}`;
  const { revisionId, sourceReleaseId, document } = selectedEntry(index, {
    body,
    release: { releaseId, version },
    revisionId: `0198c0de-2222-7000-8000-${sha(`${index}:${version}`)}`,
  });
  return { revisionId, sourceReleaseId, document };
}

/** Twelve hex digits that differ with the text. */
function sha(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 12);
}

/** Both selection readers over fixed selections; a scoped read returns the named packages' entries. */
export function selectionReaders(selections: WikiPublicationSelections): WikiPublicationSelectionReaders {
  const documents = new Map(selections.entries.map((entry) => [entry.revisionId, entry]));
  return {
    readSelections: async (packageIds) => ({
      builtin: selections.builtin,
      entries: selections.entries
        .filter(({ packageId }) => packageIds === undefined || packageIds.includes(packageId))
        .map(({ document: _document, editions, ...entry }) => ({
          ...entry, editions: editions.map(({ revisionId, sourceReleaseId }) => ({ revisionId, sourceReleaseId })),
        })),
    }),
    readEntries: async (entries) => entries.map(({ revisionId }) => documents.get(revisionId)!),
  };
}
