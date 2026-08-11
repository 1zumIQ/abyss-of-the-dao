import { describe, expect, it } from 'vitest';

import {
  CATALOG_SEARCH_FORMAT,
  catalogSearchDocumentsCodec,
  catalogSearchManifestCodec,
  createCatalogSearchRevisionDescriptor,
} from './search-contract';

const hash = `sha256:${'a'.repeat(64)}`;

describe('Catalog search contracts', () => {
  it('decodes current documents, migrates legacy generatedAt envelopes, and rejects future schema versions', () => {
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
    expect(catalogSearchDocumentsCodec.decode(legacy)).toEqual(current);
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
