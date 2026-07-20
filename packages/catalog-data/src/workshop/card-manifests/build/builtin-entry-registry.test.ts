import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

import { catalogDataPath } from '@daoyuan/catalog-data/paths';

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
import { buildCardManifestFromSource } from './source-builder';

const CATALOG_VERSIONS = ['v49', 'v50', 'v51', 'v52'] as const;

const EXPECTED_COMPONENT_DEFAULTS = {
  v49: {
    'daoyuan.core': [0, 0, 'required'],
    'daoyuan.worldbook.core': [265, 248, 'mixed'],
    'daoyuan.worldbook.core.mvu': [5, 3, 'mixed'],
    'daoyuan.regex.core': [8, 5, 'mixed'],
    'daoyuan.regex.core.mvu.statusbar': [1, 1, 'enabled'],
  },
  v50: {
    'daoyuan.core': [0, 0, 'required'],
    'daoyuan.worldbook.core': [274, 255, 'mixed'],
    'daoyuan.worldbook.core.mvu': [5, 3, 'mixed'],
    'daoyuan.regex.core': [8, 5, 'mixed'],
    'daoyuan.regex.core.mvu.statusbar': [1, 1, 'enabled'],
    'daoyuan.聚宝乾坤': [6, 6, 'enabled'],
  },
  v51: {
    'daoyuan.core': [0, 0, 'required'],
    'daoyuan.worldbook.core': [274, 255, 'mixed'],
    'daoyuan.worldbook.core.mvu': [5, 3, 'mixed'],
    'daoyuan.regex.core': [8, 5, 'mixed'],
    'daoyuan.regex.core.mvu.statusbar': [1, 1, 'enabled'],
    'daoyuan.聚宝乾坤': [6, 6, 'enabled'],
  },
  v52: {
    'daoyuan.core': [0, 0, 'required'],
    'daoyuan.worldbook.core': [291, 269, 'mixed'],
    'daoyuan.worldbook.core.mvu': [5, 3, 'mixed'],
    'daoyuan.regex.core': [16, 9, 'mixed'],
    'daoyuan.regex.core.mvu.statusbar': [1, 1, 'enabled'],
    'daoyuan.聚宝乾坤': [7, 7, 'enabled'],
    'daoyuan.桃花灼灼': [4, 4, 'enabled'],
  },
} as const;

const EXPECTED_MANAGED_ENTRY_COUNTS = {
  v49: 279,
  v50: 294,
  v51: 294,
  v52: 324,
} as const;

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
  it('contains 327 explicit logical identities and only the eight approved Characters', () => {
    expect(BUILTIN_ENTRY_REGISTRY.reviewState).toBe('reviewed');
    expect(BUILTIN_ENTRY_REGISTRY.entries).toHaveLength(327);
    expect(BUILTIN_ENTRY_REGISTRY.entries.filter(({ kind }) => kind === 'worldbook'))
      .toHaveLength(302);
    expect(BUILTIN_ENTRY_REGISTRY.entries.filter(({ kind }) => kind === 'character'))
      .toHaveLength(8);
    expect(BUILTIN_ENTRY_REGISTRY.entries.filter(({ kind }) => kind === 'regex'))
      .toHaveLength(17);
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
    const members = (catalogVersion: CatalogVersionKey, componentId: string) => new Set(
      getReviewedBuiltinEntriesForCatalogVersion(catalogVersion)
        .filter((entry) => entry.componentId === componentId)
        .map(({ entryId }) => entryId),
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

    for (const catalogVersion of CATALOG_VERSIONS) {
      expect(members(catalogVersion, 'daoyuan.worldbook.core.mvu'))
        .toEqual(mvuWorldbookEntries);
      expect(members(catalogVersion, 'daoyuan.regex.core.mvu.statusbar'))
        .toEqual(statusbarEntries);
    }
    for (const catalogVersion of ['v50', 'v51'] as const) {
      expect(members(catalogVersion, 'daoyuan.聚宝乾坤')).toEqual(treasureEntries);
    }
    expect(members('v52', 'daoyuan.聚宝乾坤')).toEqual(new Set([
      ...treasureEntries,
      'daoyuan.character.百铃',
    ]));
    expect(members('v52', 'daoyuan.桃花灼灼')).toEqual(new Set([
      'daoyuan.worldbook.势力详情_桃花宗',
      'daoyuan.character.桃幽',
      'daoyuan.character.颜小落',
      'daoyuan.character.桃夭诺',
    ]));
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

  it.each(CATALOG_VERSIONS)(
    'fully covers %s in source order with reviewed component defaults',
    (catalogVersion) => {
      const source = readSource(catalogVersion) as {
        data: {
          character_book: { entries: Array<{ id: number; enabled: boolean }> };
          extensions: { regex_scripts: Array<{ id: string; disabled: boolean }> };
        };
      };
      const plan = createReviewedCardManifestSourcePlan(source, catalogVersion);
      const manifest = buildCardManifestFromSource(source, plan).data;
      const entriesById = new Map(manifest.entries.map((entry) => [entry.entryId, entry]));

      expect(manifest.entries).toHaveLength(EXPECTED_MANAGED_ENTRY_COUNTS[catalogVersion]);
      expect(manifest.entries.map(({ sourceBinding }) => sourceBinding.sourceId)).toEqual([
        ...source.data.character_book.entries.map(({ id }) => id),
        ...source.data.extensions.regex_scripts.map(({ id }) => id),
      ]);
      expect(manifest.entries.map(({ defaultEnabled }) => defaultEnabled)).toEqual([
        ...source.data.character_book.entries.map(({ enabled }) => enabled),
        ...source.data.extensions.regex_scripts.map(({ disabled }) => !disabled),
      ]);

      const actualDefaults = Object.fromEntries(manifest.components.map((component) => {
        const enabledCount = component.memberEntryIds.filter((entryId) => (
          entriesById.get(entryId)?.defaultEnabled
        )).length;
        const summary = component.id === 'daoyuan.core'
          ? 'required'
          : enabledCount === 0
          ? 'disabled'
          : enabledCount === component.memberEntryIds.length
            ? 'enabled'
            : 'mixed';
        return [component.id, [component.memberEntryIds.length, enabledCount, summary]];
      }));
      expect(actualDefaults).toEqual(EXPECTED_COMPONENT_DEFAULTS[catalogVersion]);
    },
  );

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
});
