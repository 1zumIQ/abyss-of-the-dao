import { describe, expect, it } from 'vitest';

import { WIKI_ENTRY_KINDS } from '@daoyuan/content/wiki-dataset/identity';
import {
  WORKSHOP_ENTRY_CONTENT_VERSIONS,
  workshopEntityEntryKindSchemaAt,
  workshopEntityEntryKindsAt,
  workshopEntryKindsAt,
} from '@daoyuan/domain/entry-content';
import {
  isWorkshopEntityEntry,
  isWorkshopEntityEntryKind,
  WORKSHOP_WIKI_DOCUMENTED_ENTRY_KINDS,
  workshopEntryWikiKind,
} from '@daoyuan/domain/entry-content/facts';
import { WORKSHOP_ENTRY_KIND_FACTS, WORKSHOP_ENTRY_KINDS } from '@daoyuan/domain/entry-content/kinds';
import { WORKSHOP_ENTRY_RESOURCE_KINDS, isWorkshopEntryResourceKind } from '@daoyuan/domain/entry-content/resource';

describe('named entry-kind subsets', () => {
  it('derives each version\'s entity kinds from the entity fact, in vocabulary order', () => {
    for (const version of WORKSHOP_ENTRY_CONTENT_VERSIONS) {
      const expected = workshopEntryKindsAt(version).filter((kind) => WORKSHOP_ENTRY_KIND_FACTS[kind].entity);
      expect(workshopEntityEntryKindsAt(version)).toEqual(expected);
      expect(workshopEntityEntryKindSchemaAt(version).options).toEqual(expected);
    }
    expect(workshopEntityEntryKindsAt(1)).toEqual(['worldbook', 'character']);
    for (const kind of WORKSHOP_ENTRY_KINDS) {
      expect(isWorkshopEntityEntryKind(kind)).toBe(WORKSHOP_ENTRY_KIND_FACTS[kind].entity);
      expect(isWorkshopEntityEntry({ type: kind })).toBe(WORKSHOP_ENTRY_KIND_FACTS[kind].entity);
    }
    expect(isWorkshopEntityEntryKind('lore')).toBe(false);
    expect(isWorkshopEntityEntryKind('toString')).toBe(false);
  });

  it('derives the resource kinds from the resource fact', () => {
    expect(WORKSHOP_ENTRY_RESOURCE_KINDS).toEqual(['regex', 'script']);
    for (const kind of WORKSHOP_ENTRY_KINDS) {
      expect(isWorkshopEntryResourceKind(kind)).toBe(WORKSHOP_ENTRY_KIND_FACTS[kind].resource);
    }
  });

  it('maps the kinds the Wiki documents to the Wiki document kinds they are stored as', () => {
    // Wiki revisions and Dataset documents store these names.
    expect(Object.fromEntries(WORKSHOP_ENTRY_KINDS.map((kind) => [kind, workshopEntryWikiKind(kind)]))).toEqual({
      worldbook: 'lore',
      character: 'character',
      regex: null,
      script: null,
    });
    expect(WORKSHOP_WIKI_DOCUMENTED_ENTRY_KINDS).toEqual(['worldbook', 'character']);
    expect(new Set(WORKSHOP_WIKI_DOCUMENTED_ENTRY_KINDS.map(workshopEntryWikiKind))).toEqual(new Set(WIKI_ENTRY_KINDS));
  });
});
