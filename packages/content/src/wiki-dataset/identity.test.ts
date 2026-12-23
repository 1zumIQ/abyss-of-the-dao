import { describe, expect, it } from 'vitest';

import {
  builtinWikiEntryId,
  builtinWikiEntryNumber,
  WIKI_ENTRY_KINDS,
  wikiEntryIdSchema,
  wikiEntryReferenceKey,
} from '@daoyuan/content/wiki-dataset/identity';

const workshopEntryId = 'workshop:0198c0de-0000-7000-8000-000000000001';

describe('Wiki entry identity', () => {
  it('keeps the persisted entry kinds in their published order', () => {
    // Dataset documents, term indexes and term summaries store these names; sitemaps list them in this order.
    expect(WIKI_ENTRY_KINDS).toEqual(['character', 'lore']);
  });

  it('round-trips builtin record numbers through entry IDs', () => {
    for (const number of [0, 241, 999_999_999]) {
      const id = builtinWikiEntryId(number);
      expect(wikiEntryIdSchema.safeParse(id).success).toBe(true);
      expect(builtinWikiEntryNumber(id)).toBe(number);
    }
    expect(builtinWikiEntryId(241)).toBe('wiki:241');
    expect(() => builtinWikiEntryId(-1)).toThrow(RangeError);
    expect(() => builtinWikiEntryId(1.5)).toThrow(RangeError);
    expect(builtinWikiEntryNumber(workshopEntryId)).toBeNull();
    expect(builtinWikiEntryNumber('wiki:01')).toBeNull();
  });

  it('keys references by Dataset and entry', () => {
    expect(wikiEntryReferenceKey({ datasetId: 'builtin:v55', id: 'wiki:241' })).toBe('builtin:v55 wiki:241');
  });
});
