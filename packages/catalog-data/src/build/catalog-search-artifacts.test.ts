import { createHash } from 'node:crypto';
import {
  catalogSearchDocumentSchema,
  validateCatalogSearchDocumentClosure,
} from '@daoyuan/catalog/search';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { restoreOramaSnapshot } from '@daoyuan/search/orama';
import { describe, expect, it } from 'vitest';

import {
  buildCatalogSearchProjection,
  buildCatalogSearchVersionArtifacts,
  decodeCatalogSearchPinyinDictionary,
} from './catalog-search-artifacts';

const generatedAt = '2026-07-29T00:00:00.000Z';
const dictionary = decodeCatalogSearchPinyinDictionary({
  schemaVersion: 1,
  entries: {},
});

function projection() {
  return buildCatalogSearchProjection({
    characters: {
      sourceVersion: 'v52',
      generatedAt,
      characters: [{
        id: 7,
        name: ' 林若悠 ',
        aliases: ['若悠', '若悠'],
        affiliation: '玉灵宫',
        affiliations: ['玉灵宫'],
        realm: '金仙境初期',
        realmTier: '金仙境',
        world: '仙界',
        rawText: ' 来自天南的修士 ',
      }],
    },
    lore: {
      sourceVersion: 'v52',
      generatedAt,
      entries: [{
        id: 3,
        title: '境界',
        keys: ['修为'],
        category: '境界体系',
        rawText: '炼气之后是筑基。',
      }],
    },
    fortunes: {
      sourceVersion: 'v52',
      generatedAt,
      fortunes: [{
        id: 9,
        name: '真·天命',
        categoryLabel: '真气运',
        description: '得天地眷顾。',
      }],
    },
    dictionary,
  });
}

describe('Catalog search artifact builder', () => {
  it('projects normalized scope documents with deterministic pinyin fields', () => {
    const result = projection();

    expect(result.characters).toEqual([expect.objectContaining({
      key: 'character:7',
      title: '林若悠',
      aliases: ['若悠'],
      keywords: ['玉灵宫', '金仙境初期', '金仙境', '仙界'],
      content: '来自天南的修士',
      pinyin: ['linruoyou', 'ruoyou', 'yulinggong', 'jinxianjingchuqi', 'jinxianjing', 'xianjie'],
      pinyinInitials: 'lry',
    })]);
    expect(result.lore[0]?.key).toBe('lore:3');
    expect(result.fortunes[0]?.key).toBe('fortune:9');
  });

  it('produces byte-identical payloads and a descriptor-derived revision', async () => {
    const first = await buildCatalogSearchVersionArtifacts({
      sourceVersion: 'v52',
      generatedAt,
      projection: projection(),
    });
    const second = await buildCatalogSearchVersionArtifacts({
      sourceVersion: 'v52',
      generatedAt,
      projection: projection(),
    });

    expect(second).toEqual(first);
    const descriptor = {
      schemaVersion: first.manifest.schemaVersion,
      data: {
        sourceVersion: first.manifest.data.sourceVersion,
        format: first.manifest.data.format,
        scopes: first.manifest.data.scopes,
      },
    };
    expect(first.searchRevision).toBe(
      `sha256:${createHash('sha256').update(canonicalizeJson(descriptor)).digest('hex')}`,
    );
  });

  it('keeps the search revision stable across generatedAt-only differences', async () => {
    const base = await buildCatalogSearchVersionArtifacts({
      sourceVersion: 'v52',
      generatedAt,
      projection: projection(),
    });
    const later = await buildCatalogSearchVersionArtifacts({
      sourceVersion: 'v52',
      generatedAt: '2026-08-11T00:00:00.000Z',
      projection: projection(),
    });

    expect(later.searchRevision).toBe(base.searchRevision);
    expect(later.manifest.data.generatedAt).not.toBe(base.manifest.data.generatedAt);
  });

  it('writes manifest and legacy payloads pretty-printed and keeps Orama compact', async () => {
    const artifacts = await buildCatalogSearchVersionArtifacts({
      sourceVersion: 'v52',
      generatedAt,
      projection: projection(),
    });

    expect(artifacts.manifestPayload.bytes.endsWith('}\n')).toBe(true);
    expect(artifacts.manifestPayload.bytes).toContain('\n  ');
    expect(artifacts.scopes.characters.legacy.bytes.endsWith('}\n')).toBe(true);
    expect(artifacts.scopes.characters.legacy.bytes).toContain('\n    ');
    expect(artifacts.scopes.characters.orama.bytes.endsWith('}\n')).toBe(false);
    expect(artifacts.scopes.characters.orama.bytes).not.toContain('\n  ');
  });

  it('restores native Orama documents and proves the expected key closure', async () => {
    const documents = projection().characters;
    const artifacts = await buildCatalogSearchVersionArtifacts({
      sourceVersion: 'v52',
      generatedAt,
      projection: projection(),
    });
    const snapshot: unknown = JSON.parse(artifacts.scopes.characters.orama.bytes);
    const restored = await restoreOramaSnapshot({
      snapshot,
      documentCount: documents.length,
      decodeDocument: (value) => catalogSearchDocumentSchema.parse(value),
      validateDocuments: (value) => validateCatalogSearchDocumentClosure(
        'characters',
        value.map((document) => catalogSearchDocumentSchema.parse(document)),
        new Set(['character:7']),
      ),
    });

    expect(restored.documents).toEqual(documents);
  });

  it('fails closed for future or modified pinyin dictionaries', () => {
    expect(() => decodeCatalogSearchPinyinDictionary({
      schemaVersion: 2,
      entries: {},
    })).toThrow();
    expect(() => decodeCatalogSearchPinyinDictionary({
      schemaVersion: 1,
      entries: { 重口: 'zhong kou' },
    })).toThrow(/fingerprint changed/u);
  });
});
