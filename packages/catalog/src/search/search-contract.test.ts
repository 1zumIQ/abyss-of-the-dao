import { describe, expect, it } from 'vitest';

import {
  CATALOG_SEARCH_FORMAT,
  catalogSearchDocumentsCodec,
  catalogSearchManifestCodec,
  createCatalogSearchRevisionDescriptor,
} from './search-contract';

const hash = `sha256:${'a'.repeat(64)}`;

describe('Catalog search contracts', () => {
  it('decodes current documents and rejects future schema versions and wrong scope keys', () => {
    const current = catalogSearchDocumentsCodec.encode({
      sourceVersion: 'v52',
      generatedAt: '2026-07-29T00:00:00.000Z',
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
      schemaVersion: 2,
    })).toThrow();
    expect(() => catalogSearchDocumentsCodec.decode({
      ...current,
      data: {
        ...current.data,
        documents: [{ ...current.data.documents[0], key: 'lore:1' }],
      },
    })).toThrow();
  });

  it('derives the revision descriptor by removing only searchRevision', () => {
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
        generatedAt: '2026-07-29T00:00:00.000Z',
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
