import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { WIKI_ENTRY_KINDS, builtinWikiEntryId, workshopWikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import { wikiEntryOfSearchKey, wikiEntrySearchKey } from './index';

const kindArb = fc.constantFrom(...WIKI_ENTRY_KINDS);
const entryIdArb = fc.oneof(
  fc.integer({ min: 0, max: 999_999_999 }).map(builtinWikiEntryId),
  fc.uuid().map((uuid) => workshopWikiEntryId(uuid.toLowerCase())),
);
// Keys a stale or foreign artifact may carry: leading zeros, upper-case or
// short UUIDs, other prefixes and numbers past the builtin range.
const keyArb = fc.tuple(
  fc.constantFrom('character:', 'lore:', 'fortune:', 'Character:', ''),
  fc.oneof(
    fc.stringMatching(/^[0-9]{1,11}$/u),
    fc.uuid().map((uuid) => `workshop:${uuid}`),
    fc.uuid().map((uuid) => `workshop:${uuid.toUpperCase()}`),
    fc.uuid().map((uuid) => `wiki:${uuid}`),
    fc.string({ maxLength: 12 }),
  ),
).map(([prefix, local]) => `${prefix}${local}`);

describe('Wiki entry search keys', () => {
  it('read back the kind and entry each key was written for', () => {
    fc.assert(
      fc.property(kindArb, entryIdArb, (kind, id) => {
        expect(wikiEntryOfSearchKey(wikiEntrySearchKey(kind, id))).toEqual({ kind, id });
      }),
      { numRuns: 200, seed: 20261227 },
    );
  });

  it('name an entry only when that entry writes exactly the same key', () => {
    fc.assert(
      fc.property(keyArb, (key) => {
        const entry = wikiEntryOfSearchKey(key);
        if (entry !== null) expect(wikiEntrySearchKey(entry.kind, entry.id)).toBe(key);
      }),
      { numRuns: 300, seed: 20261228 },
    );
  });
});
