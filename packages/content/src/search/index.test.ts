import { describe, expect, it } from 'vitest';

import {
  CATALOG_SEARCH_FORMAT,
  canonicalizeCatalogSearchDocuments,
  createCatalogSearchRevisionDescriptor
} from '@daoyuan/search/contracts';
import {
  validateCatalogSearchDocumentClosure,
  catalogSearchDocumentsCodec,
  catalogSearchManifestCodec,
  wikiEntryOfSearchKey,
  wikiEntrySearchKey,
  wikiSearchHitReference,
} from '@daoyuan/content/search';

const hash = `sha256:${'a'.repeat(64)}`;

describe('Catalog search contracts', () => {
  it('decodes only current search document envelopes', () => {
    const current = catalogSearchDocumentsCodec.encode({
      sourceVersion: 'v52',
      scope: 'characters',
      documentSetHash: hash,
      documents: [{
        key: 'character:1',
        title: '林若悠',
        aliases: [],
        keywords: [],
        content: '',
        pinyin: ['linruoyou'],
        pinyinInitials: 'lry',
      }],
    });

    expect(catalogSearchDocumentsCodec.decode(current)).toEqual(current);
    expect(() => catalogSearchDocumentsCodec.decode({
      ...current,
      schemaVersion: 3,
    })).toThrow();

    const legacy = {
      schemaVersion: 1,
      data: {
        ...current.data,
        generatedAt: '2026-07-29T00:00:00.000Z',
      },
    };
    expect(() => catalogSearchDocumentsCodec.decode(legacy)).toThrow();
  });

  it.each([
    { sourceVersion: 'v999', scope: 'characters', key: 'character:1' },
    { sourceVersion: 'v52', scope: 'unregistered', key: 'character:1' },
    { sourceVersion: 'v52', scope: 'characters', key: 'lore:1' },
  ])('rejects project-incompatible documents at admission: $sourceVersion/$scope/$key', ({ sourceVersion, scope, key }) => {
    expect(() => catalogSearchDocumentsCodec.decode({
      schemaVersion: 2,
      data: {
        sourceVersion, scope, documentSetHash: hash,
        documents: [{ key, title: 'entry', aliases: [], keywords: [], content: '', pinyin: [], pinyinInitials: '' }],
      },
    })).toThrow();
  });

  it('checks restored key closure and orders a copy of the decoded documents', () => {
    const documents = [{ key: 'character:2' }, { key: 'character:1' }];
    const keys = new Set(['character:1', 'character:2']);
    expect(() => validateCatalogSearchDocumentClosure('characters', documents, keys)).not.toThrow();
    expect(canonicalizeCatalogSearchDocuments(documents).map(({ key }) => key)).toEqual(['character:1', 'character:2']);
    expect(documents.map(({ key }) => key)).toEqual(['character:2', 'character:1']);
    for (const invalid of [[documents[0]!, documents[0]!], [documents[0]!], [{ key: 'lore:1' }, documents[0]!]]) {
      expect(() => validateCatalogSearchDocumentClosure('characters', invalid, keys)).toThrow();
    }
  });

  it('derives the revision descriptor by removing generatedAt and searchRevision', () => {
    const scope = {
      documentCount: 1,
      documentSetHash: hash,
      artifacts: {
        orama: { sha256: hash },
        legacy: { sha256: hash },
      },
    };
    const manifest = catalogSearchManifestCodec.encode({
      sourceVersion: 'v52',
      generatedAt: '2026-07-29T00:00:00.000Z',
      searchRevision: hash,
      format: CATALOG_SEARCH_FORMAT,
      scopes: {
        characters: scope,
        lore: scope,
        fortunes: scope,
      },
    });

    expect(() => catalogSearchManifestCodec.decode({
      ...manifest, data: { ...manifest.data, sourceVersion: 'v999' },
    })).toThrow();
    expect(() => catalogSearchManifestCodec.decode({
      ...manifest, data: { ...manifest.data, scopes: { characters: scope, lore: scope } },
    })).toThrow();

    expect(createCatalogSearchRevisionDescriptor(manifest)).toEqual({
      schemaVersion: 1,
      data: {
        sourceVersion: 'v52',
        format: CATALOG_SEARCH_FORMAT,
        scopes: {
          characters: scope,
          lore: scope,
          fortunes: scope,
        },
      },
    });
  });
});

describe('Wiki entry search keys', () => {
  const workshopId = 'workshop:0198c0de-0000-7000-8000-000000000001';

  it('keeps the published builtin keys and round-trips every entry ID', () => {
    expect(wikiEntrySearchKey('character', 'wiki:241')).toBe('character:241');
    expect(wikiEntrySearchKey('lore', 'wiki:0')).toBe('lore:0');
    expect(wikiEntrySearchKey('character', workshopId)).toBe(`character:${workshopId}`);
    expect(wikiEntryOfSearchKey('character:241')).toEqual({ kind: 'character', id: 'wiki:241' });
    expect(wikiEntryOfSearchKey('lore:0')).toEqual({ kind: 'lore', id: 'wiki:0' });
    expect(wikiEntryOfSearchKey(`lore:${workshopId}`)).toEqual({ kind: 'lore', id: workshopId });
  });

  it.each(['fortune:3', 'character:007', 'character:', 'lore:wiki:3', 'character:workshop:x', '241'])(
    'names no entry for %s',
    (key) => expect(wikiEntryOfSearchKey(key)).toBeNull(),
  );

  it('identifies a hit by its Dataset: number 241 is Lore in v51 and a character in v52', () => {
    const lore = wikiSearchHitReference('builtin:v51', 'lore:241');
    const character = wikiSearchHitReference('builtin:v52', 'character:241');
    expect(lore).toEqual({ datasetId: 'builtin:v51', id: 'wiki:241', kind: 'lore' });
    expect(character).toEqual({ datasetId: 'builtin:v52', id: 'wiki:241', kind: 'character' });
    expect(wikiSearchHitReference('builtin:v52', 'fortune:241')).toBeNull();
  });
});
