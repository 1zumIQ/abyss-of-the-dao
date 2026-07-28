import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

import { catalogDataPath } from '@daoyuan/catalog-data/paths';
import {
  CARD_MANIFEST_CATALOG_VERSIONS,
  type CardManifestCatalogVersion,
} from '@daoyuan/catalog-data/workshop-card-manifests';
import {
  BUILTIN_ENTRY_REGISTRY,
  builtinEntryRegistrySchemaV1,
  getReviewedBuiltinEntriesForCatalogVersion,
  type CatalogVersionKey,
} from './builtin-entry-registry';
import { generateBuiltinEntryRegistryCandidate } from './generate-entry-registry-candidates';
import {
  createReviewedCardManifestSourcePlan,
  ReviewedBuiltinEntrySourceError,
} from './reviewed-source-plan';
import {
  buildCardManifestFromSource,
  CardManifestSourceCoverageError,
} from './source-builder';

function readSource(catalogVersion: CatalogVersionKey): unknown {
  return JSON.parse(fs.readFileSync(
    catalogDataPath(`data/catalog/versions/${catalogVersion}/source.json`),
    'utf8',
  )) as unknown;
}

function sourceLocatorKey(locator: Readonly<{
  sourceType: 'worldbook' | 'regex';
  sourceId: number | string;
  sourceName: string;
}>): string {
  return `${locator.sourceType}:${locator.sourceId}:${locator.sourceName}`;
}

describe('reviewed built-in entry registry', () => {
  it('contains unique reviewed identities and only the approved Characters', () => {
    expect(BUILTIN_ENTRY_REGISTRY.reviewState).toBe('reviewed');
    const entryIds = BUILTIN_ENTRY_REGISTRY.entries.map(({ entryId }) => entryId);
    expect(new Set(entryIds).size).toBe(entryIds.length);
    expect(BUILTIN_ENTRY_REGISTRY.entries
      .filter(({ kind }) => kind === 'character')
      .map(({ entryId }) => entryId)).toEqual([
      'daoyuan.character.金玉满',
      'daoyuan.character.小翠',
      'daoyuan.character.万金柝',
      'daoyuan.character.万璇玑',
      'daoyuan.character.百铃',
      'daoyuan.character.桃幽',
      'daoyuan.character.颜小落',
      'daoyuan.character.桃夭诺',
    ]);
  });

  it('keeps exact locators on one identity and records only the approved UUID rotations', () => {
    const ownersByLocator = new Map<string, Set<string>>();
    for (const entry of BUILTIN_ENTRY_REGISTRY.entries) {
      for (const binding of entry.bindings) {
        const key = sourceLocatorKey(binding.sourceLocator);
        const owners = ownersByLocator.get(key) ?? new Set<string>();
        owners.add(entry.entryId);
        ownersByLocator.set(key, owners);
      }
    }
    expect([...ownersByLocator.values()].every((owners) => owners.size === 1)).toBe(true);

    const statusbar = BUILTIN_ENTRY_REGISTRY.entries.find(({ entryId }) => (
      entryId === 'daoyuan.regex.mvu_statusbar'
    ));
    const characterCreator = BUILTIN_ENTRY_REGISTRY.entries.find(({ entryId }) => (
      entryId === 'daoyuan.regex.开局创造人物2'
    ));
    expect(statusbar?.bindings).toEqual([
      expect.objectContaining({
        catalogVersions: ['v49'],
        sourceLocator: expect.objectContaining({
          sourceId: '76f03612-aaff-4a5d-ae90-62ad664c90d1',
        }),
      }),
      expect.objectContaining({
        catalogVersions: ['v50', 'v51'],
        sourceLocator: expect.objectContaining({
          sourceId: 'a42af99e-c5bf-4cef-a098-46255a7dcaf1',
        }),
      }),
      expect.objectContaining({
        catalogVersions: ['v52'],
        sourceLocator: expect.objectContaining({
          sourceId: '42f2dc7e-7433-420e-a2c1-b66c4de0f3bb',
        }),
      }),
      expect.objectContaining({
        catalogVersions: ['v53'],
        sourceLocator: expect.objectContaining({
          sourceId: '66a24597-17b6-4bd3-8650-642ee4d1099c',
        }),
      }),
    ]);
    expect(characterCreator?.bindings).toEqual([
      expect.objectContaining({
        catalogVersions: ['v49'],
        sourceLocator: expect.objectContaining({
          sourceId: '3b86a98d-6cd1-4b9f-9aca-14c486503508',
        }),
      }),
      expect.objectContaining({
        catalogVersions: ['v50', 'v51', 'v52'],
        sourceLocator: expect.objectContaining({
          sourceId: '525b64bd-cb0c-4bc4-886d-fdd8d0a1c428',
        }),
      }),
    ]);
  });

  it('pins every manually reviewed specialist component member', () => {
    const members = (
      catalogVersion: CardManifestCatalogVersion,
      componentId: string,
    ) => new Set(
      createReviewedCardManifestSourcePlan(
        readSource(catalogVersion),
        catalogVersion,
      ).components.find(({ id }) => id === componentId)?.memberEntryIds ?? [],
    );
    const mvuWorldbookEntries = new Set([
      'daoyuan.worldbook.mvu_update',
      'daoyuan.worldbook.变量列表',
      'daoyuan.worldbook.mvu_update_变量输出格式',
      'daoyuan.worldbook.mvu_update_变量输出格式强调',
      'daoyuan.worldbook.initvar_初始',
    ]);
    const statusbarEntries = new Set(['daoyuan.regex.mvu_statusbar']);
    const treasureEntries = new Set([
      'daoyuan.worldbook.势力详情_万宝楼',
      'daoyuan.worldbook.势力详情_黑金阁',
      'daoyuan.character.金玉满',
      'daoyuan.character.小翠',
      'daoyuan.character.万金柝',
      'daoyuan.character.万璇玑',
    ]);

    for (const catalogVersion of CARD_MANIFEST_CATALOG_VERSIONS) {
      expect(members(catalogVersion, 'daoyuan.worldbook.core.mvu'))
        .toEqual(mvuWorldbookEntries);
      expect(members(catalogVersion, 'daoyuan.regex.core.mvu.statusbar'))
        .toEqual(new Set([
          ...statusbarEntries,
          ...(catalogVersion === 'v53'
            ? ['daoyuan.regex.吃鱼_mvu状态栏_v1_9_3']
            : []),
        ]));
    }
    for (const catalogVersion of ['v50', 'v51'] as const) {
      expect(members(catalogVersion, 'daoyuan.聚宝乾坤')).toEqual(treasureEntries);
    }
    for (const catalogVersion of ['v52', 'v53'] as const) {
      expect(members(catalogVersion, 'daoyuan.聚宝乾坤')).toEqual(new Set([
        ...treasureEntries,
        'daoyuan.character.百铃',
      ]));
      expect(members(catalogVersion, 'daoyuan.桃花灼灼')).toEqual(new Set([
        'daoyuan.worldbook.势力详情_桃花宗',
        'daoyuan.character.桃幽',
        'daoyuan.character.颜小落',
        'daoyuan.character.桃夭诺',
      ]));
    }
  });

  it('retires identities when a Worldbook numeric ID changes semantic meaning', () => {
    const expected = [
      ['v49', 19, '灵石', 'daoyuan.worldbook.灵石'],
      ['v50', 19, '玄天界灵石体系', 'daoyuan.worldbook.玄天界灵石体系'],
      ['v51', 239, '炼丹体系', 'daoyuan.worldbook.炼丹体系'],
      ['v52', 239, '丹器体系', 'daoyuan.worldbook.丹器体系'],
      ['v51', 241, '炼器体系', 'daoyuan.worldbook.炼器体系'],
      ['v52', 241, '人物详情：魏喑', 'daoyuan.worldbook.人物详情_魏喑'],
    ] as const;

    for (const [catalogVersion, sourceId, sourceName, entryId] of expected) {
      expect(getReviewedBuiltinEntriesForCatalogVersion(catalogVersion).find((entry) => (
        entry.sourceLocator.sourceType === 'worldbook'
        && entry.sourceLocator.sourceId === sourceId
      ))).toMatchObject({
        entryId,
        kind: 'worldbook',
        sourceLocator: { sourceType: 'worldbook', sourceId, sourceName },
      });
    }
  });

  it.each(CARD_MANIFEST_CATALOG_VERSIONS)(
    'fully covers %s in source order with source defaults',
    (catalogVersion) => {
      const source = readSource(catalogVersion) as {
        data: {
          character_book: { entries: Array<{ id: number; enabled: boolean }> };
          extensions: { regex_scripts: Array<{ id: string; disabled: boolean }> };
        };
      };
      const plan = createReviewedCardManifestSourcePlan(source, catalogVersion);
      const manifest = buildCardManifestFromSource(source, plan).data;

      expect(manifest.entries).toHaveLength(
        source.data.character_book.entries.length
        + source.data.extensions.regex_scripts.length,
      );
      expect(manifest.entries.map(({ sourceBinding }) => sourceBinding.sourceId)).toEqual([
        ...source.data.character_book.entries.map(({ id }) => id),
        ...source.data.extensions.regex_scripts.map(({ id }) => id),
      ]);
      expect(manifest.entries.map(({ defaultEnabled }) => defaultEnabled)).toEqual([
        ...source.data.character_book.entries.map(({ enabled }) => enabled),
        ...source.data.extensions.regex_scripts.map(({ disabled }) => !disabled),
      ]);
      const componentEntryIds = manifest.components.flatMap(
        ({ memberEntryIds }) => memberEntryIds,
      );
      expect(new Set(componentEntryIds)).toEqual(
        new Set(manifest.entries.map(({ entryId }) => entryId)),
      );
      expect(componentEntryIds).toHaveLength(manifest.entries.length);
    },
  );

  it('keeps stable identities across exact v53 inheritance and reviewed deltas', () => {
    const v52 = buildCardManifestFromSource(
      readSource('v52'),
      createReviewedCardManifestSourcePlan(readSource('v52'), 'v52'),
    ).data;
    const v53 = buildCardManifestFromSource(
      readSource('v53'),
      createReviewedCardManifestSourcePlan(readSource('v53'), 'v53'),
    ).data;
    const entryAt = (
      manifest: typeof v53,
      sourceType: 'worldbook' | 'regex',
      sourceId: number | string,
    ) => manifest.entries.find(({ sourceBinding }) => (
      sourceBinding.sourceType === sourceType
      && sourceBinding.sourceId === sourceId
    ));

    expect(entryAt(v53, 'worldbook', 154)?.entryId)
      .toBe(entryAt(v52, 'worldbook', 154)?.entryId);
    expect(entryAt(v53, 'regex', '66a24597-17b6-4bd3-8650-642ee4d1099c')?.entryId)
      .toBe('daoyuan.regex.mvu_statusbar');
    expect(v53.entries.filter(({ sourceBinding }) => (
      sourceBinding.sourceType === 'worldbook'
      && sourceBinding.sourceId >= 307
    ))).toHaveLength(12);
    expect(v53.entries.some(({ sourceBinding }) => (
      sourceBinding.sourceName === '开局创造角色'
    ))).toBe(false);
  });

  it('keeps generated name-based candidates outside the reviewed authority', () => {
    const candidate = generateBuiltinEntryRegistryCandidate() as {
      reviewState: string;
      entries: unknown[];
    };

    expect(candidate.reviewState).toBe('candidate');
    expect(candidate.entries.length).toBeGreaterThan(0);
    expect(builtinEntryRegistrySchemaV1.safeParse(candidate).success).toBe(false);
  });

  it('fails closed when an exact reviewed locator drifts', () => {
    const source = readSource('v52') as {
      data: { character_book: { entries: Array<{ id: number; comment: string }> } };
    };
    source.data.character_book.entries[227]!.comment = '[mvu_update] renamed';

    expect(() => createReviewedCardManifestSourcePlan(source, 'v52')).toThrow(
      ReviewedBuiltinEntrySourceError,
    );
  });

  it('leaves a changed inherited locator unmapped so strict coverage fails', () => {
    const source = readSource('v53') as {
      data: { character_book: { entries: Array<{ id: number; comment: string }> } };
    };
    const inheritedEntry = source.data.character_book.entries.find(({ id }) => id === 153);
    if (!inheritedEntry) throw new Error('Missing v53 inherited fixture entry');
    inheritedEntry.comment = '详细人物:宋文（改名）';

    const plan = createReviewedCardManifestSourcePlan(source, 'v53');
    expect(() => buildCardManifestFromSource(source, plan)).toThrow(
      CardManifestSourceCoverageError,
    );
  });
});
