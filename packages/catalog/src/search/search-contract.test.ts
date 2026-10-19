import { describe, expect, it } from 'vitest';

import {
  CATALOG_SEARCH_FORMAT,
  canonicalizeCatalogSearchDocuments,
  validateCatalogSearchDocumentClosure,
  catalogSearchDocumentsCodec,
  catalogSearchManifestCodec,
  createCatalogSearchRevisionDescriptor,
} from './search-contract';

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
    expect(() => catalogSearchDocumentsCodec.decode({
      ...current,
      data: {
        ...current.data,
        documents: [{ ...current.data.documents[0], key: 'lore:1' }],
      },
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
