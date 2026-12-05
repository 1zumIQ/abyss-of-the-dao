import { WORKSHOP_CHARACTER_POOL_CORE_VERSIONS, CARD_MANIFEST_CORE_VERSIONS, type CardManifestCoreVersion } from '@daoyuan/content/versioning/cards';
import fs from 'node:fs';
import semver from 'semver';
import { describe, expect, it } from 'vitest';

import { catalogDataPath } from '@daoyuan/data/paths';
import {
  CARD_SOURCE_TYPES,
  managedEntryDefinitionSchemaV1,
} from '@daoyuan/domain/card-manifest';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  workshopCharacterPoolFindRegex,
} from '@daoyuan/domain/tavern/character-regex-contract';
import {
  BUILTIN_ENTRY_REGISTRY,
  builtinEntryRegistrySchema,
  getReviewedBuiltinEntriesForCoreVersion,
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

function readSource(coreVersion: CardManifestCoreVersion): unknown {
  return JSON.parse(fs.readFileSync(
    catalogDataPath(`data/cards/${coreVersion}/source.json`),
    'utf8',
  )) as unknown;
}

function sourceLocatorKey(locator: Readonly<{
  sourceType: 'worldbook' | 'regex' | 'script';
  sourceId: number | string;
  sourceName: string;
}>): string {
  return `${locator.sourceType}:${locator.sourceId}:${locator.sourceName}`;
}

describe('reviewed built-in entry registry', () => {
  it('freezes the CardManifest entry kinds and source types in its schema', () => {
    const [sourceBacked, buildGenerated] = managedEntryDefinitionSchemaV1.options;
    const manifestKinds = new Set([
      ...sourceBacked.options.map((option) => option.shape.kind.value),
      buildGenerated.shape.kind.value,
    ]);
    const registryEntries = builtinEntryRegistrySchema.shape.entries.element.options;

    expect(new Set(registryEntries.map((option) => option.shape.kind.value))).toEqual(manifestKinds);
    expect([...new Set(registryEntries.map((option) => (
      option.shape.bindings.element.shape.sourceLocator.shape.sourceType.value
    )))].sort()).toEqual([...CARD_SOURCE_TYPES].sort());
  });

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
      'daoyuan.character.谭茜',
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
        coreVersions: ['4.9.0'],
        sourceLocator: expect.objectContaining({
          sourceId: '76f03612-aaff-4a5d-ae90-62ad664c90d1',
        }),
      }),
      expect.objectContaining({
        coreVersions: ['5.0.0', '5.1.0'],
        sourceLocator: expect.objectContaining({
          sourceId: 'a42af99e-c5bf-4cef-a098-46255a7dcaf1',
        }),
      }),
      expect.objectContaining({
        coreVersions: ['5.2.0'],
        sourceLocator: expect.objectContaining({
          sourceId: '42f2dc7e-7433-420e-a2c1-b66c4de0f3bb',
        }),
      }),
      expect.objectContaining({
        coreVersions: ['5.3.0'],
        sourceLocator: expect.objectContaining({
          sourceId: '1a17b0eb-48a4-43a7-bcd2-0160eb72465f',
        }),
      }),
      expect.objectContaining({
        coreVersions: ['5.4.0'],
        sourceLocator: expect.objectContaining({
          sourceId: 'b3401833-e93e-4c76-92ff-2220083959d0',
        }),
      }),
      expect.objectContaining({
        coreVersions: ['5.5.0'],
        sourceLocator: expect.objectContaining({
          sourceId: '305b0d01-d747-4d50-8410-375ec9a73385',
        }),
      }),
      expect.objectContaining({
        coreVersions: ['5.5.5'],
        sourceLocator: expect.objectContaining({
          sourceId: '50986036-4b8f-4013-87e9-32b146e8119e',
        }),
      }),
      expect.objectContaining({
        coreVersions: ['5.6.0'],
        sourceLocator: expect.objectContaining({
          sourceId: '6c600101-21fe-4bb5-a8df-e78bb0930688',
        }),
      }),
    ]);
    expect(characterCreator?.bindings).toEqual([
      expect.objectContaining({
        coreVersions: ['4.9.0'],
        sourceLocator: expect.objectContaining({
          sourceId: '3b86a98d-6cd1-4b9f-9aca-14c486503508',
        }),
      }),
      expect.objectContaining({
        coreVersions: ['5.0.0', '5.1.0', '5.2.0'],
        sourceLocator: expect.objectContaining({
          sourceId: '525b64bd-cb0c-4bc4-886d-fdd8d0a1c428',
        }),
      }),
      expect.objectContaining({
        coreVersions: ['5.4.0'],
        sourceLocator: expect.objectContaining({
          sourceId: '86184967-d9de-4918-bee1-da2af0ed860d',
        }),
      }),
    ]);
  });

  it('pins every manually reviewed specialist component member', () => {
    const members = (
      coreVersion: CardManifestCoreVersion,
      componentId: string,
    ) => new Set(
      createReviewedCardManifestSourcePlan(
        readSource(coreVersion),
        coreVersion,
      ).components.find(({ id }) => id === componentId)?.memberEntryIds ?? [],
    );
    const mvuEntries = new Set([
      'daoyuan.worldbook.mvu_update',
      'daoyuan.worldbook.变量列表',
      'daoyuan.worldbook.mvu_update_变量输出格式',
      'daoyuan.worldbook.mvu_update_变量输出格式强调',
      'daoyuan.worldbook.initvar_初始',
    ]);
    const logicReviewEntries = new Set([
      'daoyuan.worldbook.合理性审查',
      'daoyuan.worldbook.防全知',
    ]);
    const xuantianRealmEntries = new Set([
      'daoyuan.worldbook.内容控制开关_玄天界_二选一',
      'daoyuan.worldbook.玄天界介绍',
      'daoyuan.worldbook.玄天界主要势力与组织',
      'daoyuan.worldbook.玄天界关键人物',
      'daoyuan.worldbook.玄天界核心规则',
      'daoyuan.worldbook.玄天界周期性秘境',
      'daoyuan.worldbook.玄天界前期保护机制',
      'daoyuan.worldbook.玄天界宗门生成',
      'daoyuan.worldbook.玄天界城市生成',
    ]);
    const immortalRealmEntries = new Set([
      'daoyuan.worldbook.内容控制开关_仙界_二选一',
      'daoyuan.worldbook.仙界介绍',
      'daoyuan.worldbook.仙界核心区域',
      'daoyuan.worldbook.仙界特殊区域',
      'daoyuan.worldbook.仙界天骄大比',
      'daoyuan.worldbook.仙界飞升',
      'daoyuan.worldbook.仙界关键人物',
      'daoyuan.worldbook.仙界宗门生成',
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

    // These exact historical membership facts do not describe future card contents.
    for (const coreVersion of ['4.9.0', '5.0.0', '5.1.0', '5.2.0', '5.3.0', '5.4.0', '5.4.2'] as const) {
      expect(members(coreVersion, 'daoyuan.worldbook.core.mvu'))
        .toEqual(new Set([
          ...mvuEntries,
          ...(coreVersion === '5.4.0' || coreVersion === '5.4.2'
            ? ['daoyuan.script.mvu', 'daoyuan.script.mvu_schema'] : []),
        ]));
      expect(members(coreVersion, 'daoyuan.logic_review'))
        .toEqual(new Set([
          ...logicReviewEntries,
          ...(coreVersion === '5.4.0' || coreVersion === '5.4.2'
            ? ['daoyuan.worldbook.天道战斗审查']
            : []),
        ]));
      for (const entryId of [
        'daoyuan.regex.美化_变量更新中',
        'daoyuan.regex.不发送_去除变量更新',
        'daoyuan.regex.美化_完整变量更新',
        'daoyuan.regex.不输出思考',
      ]) {
        expect(members(coreVersion, 'daoyuan.regex.core').has(entryId)).toBe(true);
      }
      expect(members(coreVersion, 'daoyuan.realm.xuantian'))
        .toEqual(new Set([
          ...xuantianRealmEntries,
          ...(coreVersion === '4.9.0'
            ? []
            : [
                'daoyuan.worldbook.玄天界宗门体系',
                'daoyuan.worldbook.玄天界灵石体系',
              ]),
        ]));
      expect(members(coreVersion, 'daoyuan.realm.immortal'))
        .toEqual(immortalRealmEntries);
      expect(members(coreVersion, 'daoyuan.character_creator'))
        .toEqual(new Set(['daoyuan.regex.开局创造人物2']));
      expect(members(coreVersion, 'daoyuan.regex.core.mvu.statusbar'))
        .toEqual(new Set([
          ...statusbarEntries,
          ...((coreVersion === '5.3.0' || coreVersion === '5.4.0' || coreVersion === '5.4.2')
            ? ['daoyuan.regex.吃鱼_mvu状态栏_v1_9_5']
            : []),
        ]));
    }
    for (const coreVersion of ['5.0.0', '5.1.0'] as const) {
      expect(members(coreVersion, 'daoyuan.聚宝乾坤')).toEqual(treasureEntries);
    }
    for (const coreVersion of ['5.2.0', '5.3.0', '5.4.0'] as const) {
      expect(members(coreVersion, 'daoyuan.聚宝乾坤')).toEqual(new Set([
        ...treasureEntries,
        'daoyuan.character.百铃',
        ...(coreVersion === '5.4.0' ? ['daoyuan.character.谭茜'] : []),
      ]));
      expect(members(coreVersion, 'daoyuan.桃花灼灼')).toEqual(new Set([
        'daoyuan.worldbook.势力详情_桃花宗',
        'daoyuan.character.桃幽',
        'daoyuan.character.颜小落',
        'daoyuan.character.桃夭诺',
      ]));
      expect(members(coreVersion, 'daoyuan.encounter.xuantian')).toEqual(
        new Set(['daoyuan.worldbook.玄天界动态人物相遇']),
      );
      expect(members(coreVersion, 'daoyuan.encounter.immortal')).toEqual(
        new Set(['daoyuan.worldbook.仙界动态人物相遇']),
      );
    }
  });

  it('publishes installation-only dependencies for the reviewed component split', () => {
    const source = readSource('5.2.0');
    const plan = createReviewedCardManifestSourcePlan(source, '5.2.0');
    const components = new Map<string, (typeof plan.components)[number]>(
      plan.components.map(
        (component) => [component.id, component] as const,
      ),
    );
    const relations = (componentId: string) => {
      const component = components.get(componentId);
      expect(component).toBeDefined();
      return component!;
    };

    expect(relations('daoyuan.worldbook.core.mvu').dependencies).toEqual({
      'daoyuan.core': '>=4.9.0 <6.0.0',
    });
    expect(relations('daoyuan.logic_review').dependencies).toEqual({
      'daoyuan.core': '>=4.9.0 <6.0.0',
    });
    expect(relations('daoyuan.realm.xuantian')).toMatchObject({
      dependencies: { 'daoyuan.core': '>=4.9.0 <6.0.0' },
      conflicts: {},
    });
    expect(relations('daoyuan.realm.immortal')).toMatchObject({
      dependencies: { 'daoyuan.core': '>=4.9.0 <6.0.0' },
      conflicts: {},
    });
    expect(relations('daoyuan.encounter.xuantian').dependencies).toEqual({
      'daoyuan.realm.xuantian': '>=5.2.0 <6.0.0',
      'daoyuan.worldbook.core.mvu': '>=5.2.0 <6.0.0',
    });
    expect(relations('daoyuan.encounter.immortal').dependencies).toEqual({
      'daoyuan.realm.immortal': '>=5.2.0 <6.0.0',
      'daoyuan.worldbook.core.mvu': '>=5.2.0 <6.0.0',
    });
    expect(relations('daoyuan.character_creator').dependencies).toEqual({
      'daoyuan.worldbook.core.mvu': '>=4.9.0 <6.0.0',
    });
    expect(relations('daoyuan.聚宝乾坤').dependencies).toEqual({
      'daoyuan.core': '>=5.0.0 <6.0.0',
    });
    expect(relations('daoyuan.桃花灼灼').dependencies).toEqual({
      'daoyuan.core': '>=5.2.0 <6.0.0',
    });
  });

  it.each(['5.2.0', '5.3.0'] as const)(
    'builds exact mutually exclusive legacy and Workshop character pools for %s',
    (coreVersion) => {
      const source = readSource(coreVersion);
      const manifest = buildCardManifestFromSource(
        source,
        createReviewedCardManifestSourcePlan(source, coreVersion),
      ).data;
      const legacy = manifest.components.find(
        ({ id }) => id === 'daoyuan.regex.legacy_character_injection',
      );
      const workshop = manifest.components.find(
        ({ id }) => id === 'daoyuan.regex.workshop_character_injection',
      );
      expect(legacy?.memberEntryIds).toHaveLength(8);
      expect(workshop?.memberEntryIds).toHaveLength(8);
      expect(legacy?.conflicts).toHaveProperty(workshop!.id);
      expect(workshop?.conflicts).toHaveProperty(legacy!.id);

      const generatedEntries = manifest.entries.filter(
        (entry) => entry.provenance === 'build-generated',
      );
      expect(generatedEntries).toHaveLength(8);
      generatedEntries.forEach((generated) => {
        const sourceEntry = manifest.entries.find(
          (entry) => entry.entryId === generated.derivedFromEntryId,
        );
        expect(sourceEntry?.provenance).toBe('source-backed');
        if (
          !sourceEntry
          || sourceEntry.kind !== 'regex'
          || sourceEntry.provenance !== 'source-backed'
          || !sourceEntry.tavernRegex
        ) throw new Error(`Expected source Regex ${generated.derivedFromEntryId}`);
        const { replaceString: sourceReplaceString, ...sourceBehavior } =
          sourceEntry.tavernRegex;
        const reviewed = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.find(
          ({ generatedEntryId }) => generatedEntryId === generated.entryId,
        );
        expect(sourceReplaceString).toMatch(/^\{\{random::?/u);
        // Only the replacement and the reviewed global find expression differ.
        expect(generated.tavernRegex).toEqual({
          ...sourceBehavior,
          findRegex: workshopCharacterPoolFindRegex(reviewed!.slot),
          replaceString: expect.any(String),
        });
      });
    },
  );

  it('fails the whole build when a reviewed character pool cannot be parsed losslessly', () => {
    const source = structuredClone(readSource('5.2.0')) as {
      data: { extensions: { regex_scripts: Array<{ id: string; replaceString: string }> } };
    };
    const target = source.data.extensions.regex_scripts.find(
      ({ id }) => id === '50421786-fbde-475d-aa43-6ed546d1bbbc',
    );
    expect(target).toBeDefined();
    target!.replaceString = '{{random::}}';

    expect(() => createReviewedCardManifestSourcePlan(source, '5.2.0'))
      .toThrow('empty or non-canonical name');
  });

  it('fails the whole build when eight legacy slots cannot choose unique names', () => {
    const source = structuredClone(readSource('5.2.0')) as {
      data: { extensions: { regex_scripts: Array<{ id: string; findRegex: string; replaceString: string }> } };
    };
    const randomPoolRegexes = source.data.extensions.regex_scripts.filter(
      ({ findRegex }) => findRegex.includes('RANDOM_'),
    );
    expect(randomPoolRegexes).toHaveLength(8);
    randomPoolRegexes.forEach((regex) => {
      regex.replaceString = '{{random::同名人物}}';
    });

    expect(() => createReviewedCardManifestSourcePlan(source, '5.2.0'))
      .toThrow('cannot produce eight unique legacy names');
  });

  it('retires identities when a Worldbook numeric ID changes semantic meaning', () => {
    const expected = [
      ['4.9.0', 19, '灵石', 'daoyuan.worldbook.灵石'],
      ['5.0.0', 19, '玄天界灵石体系', 'daoyuan.worldbook.玄天界灵石体系'],
      ['5.1.0', 239, '炼丹体系', 'daoyuan.worldbook.炼丹体系'],
      ['5.2.0', 239, '丹器体系', 'daoyuan.worldbook.丹器体系'],
      ['5.1.0', 241, '炼器体系', 'daoyuan.worldbook.炼器体系'],
      ['5.2.0', 241, '人物详情：魏喑', 'daoyuan.worldbook.人物详情_魏喑'],
    ] as const;

    for (const [coreVersion, sourceId, sourceName, entryId] of expected) {
      expect(getReviewedBuiltinEntriesForCoreVersion(coreVersion).find((entry) => (
        entry.sourceLocator.sourceType === 'worldbook'
        && entry.sourceLocator.sourceId === sourceId
      ))).toMatchObject({
        entryId,
        kind: 'worldbook',
        sourceLocator: { sourceType: 'worldbook', sourceId, sourceName },
      });
    }
  });

  it.each(CARD_MANIFEST_CORE_VERSIONS)(
    'fully covers %s in source order with source defaults',
    (coreVersion) => {
      const source = readSource(coreVersion) as {
        data: {
          character_book: { entries: Array<{ id: number; enabled: boolean }> };
          extensions: {
            regex_scripts: Array<{ id: string; disabled: boolean }>;
            tavern_helper: { scripts: Array<{ id: string; enabled: boolean }> };
          };
        };
      };
      const scripts = semver.gte(coreVersion, '5.4.0')
        ? source.data.extensions.tavern_helper.scripts : [];
      // V5.6 source row 76 is a blank editor placeholder with no managed identity.
      const worldbooks = source.data.character_book.entries.filter(
        ({ id }) => coreVersion !== '5.6.0' || id !== 76,
      );
      const plan = createReviewedCardManifestSourcePlan(source, coreVersion);
      const manifest = buildCardManifestFromSource(source, plan).data;
      const sourceEntries = manifest.entries.filter(
        (entry) => entry.provenance === 'source-backed',
      );
      const generatedEntryCount = (WORKSHOP_CHARACTER_POOL_CORE_VERSIONS as readonly string[]).includes(coreVersion)
        ? 8
        : 0;

      expect(manifest.entries).toHaveLength(
        worldbooks.length
        + source.data.extensions.regex_scripts.length
        + generatedEntryCount + scripts.length,
      );
      expect(sourceEntries.map(({ sourceBinding }) => sourceBinding.sourceId)).toEqual([
        ...worldbooks.map(({ id }) => id),
        ...source.data.extensions.regex_scripts.map(({ id }) => id),
        ...scripts.map(({ id }) => id),
      ]);
      expect(sourceEntries.map(({ defaultEnabled }) => defaultEnabled)).toEqual([
        ...worldbooks.map(({ enabled }) => enabled),
        ...source.data.extensions.regex_scripts.map(({ disabled }) => !disabled),
        ...scripts.map(({ enabled }) => enabled),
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

  it('groups the original scripts by function while retaining the existing MVU name and Regex owners', () => {
    const source = readSource('5.5.4');
    const manifest = buildCardManifestFromSource(
      source,
      createReviewedCardManifestSourcePlan(source, '5.5.4'),
    ).data;
    const owners = new Map(manifest.components.flatMap((component) => (
      component.memberEntryIds.map((id) => [id, component.id])
    )));
    expect(Object.fromEntries(manifest.entries
      .filter((entry) => entry.kind === 'script')
      .map((entry) => [entry.entryId, owners.get(entry.entryId)]))).toEqual({
      'daoyuan.script.mvu': 'daoyuan.worldbook.core.mvu',
      'daoyuan.script.mvu_schema': 'daoyuan.worldbook.core.mvu',
      'daoyuan.script.wiki': 'daoyuan.wiki',
      'daoyuan.script.workshop': 'daoyuan.workshop',
      'daoyuan.script.mvu_floating_statusbar': 'daoyuan.mvu.floating_statusbar',
      'daoyuan.script.phone': 'daoyuan.phone',
    });
    expect(manifest.components.find(({ id }) => id === 'daoyuan.worldbook.core.mvu')?.displayName)
      .toBe('MVU 数据协议');
    for (const id of [
      'daoyuan.regex.美化_变量更新中',
      'daoyuan.regex.不发送_去除变量更新',
      'daoyuan.regex.美化_完整变量更新',
    ]) {
      expect(owners.get(id)).toBe('daoyuan.regex.core');
    }
  });

  it('keeps stable identities across exact v53 inheritance and reviewed deltas', () => {
    const v52 = buildCardManifestFromSource(
      readSource('5.2.0'),
      createReviewedCardManifestSourcePlan(readSource('5.2.0'), '5.2.0'),
    ).data;
    const v53 = buildCardManifestFromSource(
      readSource('5.3.0'),
      createReviewedCardManifestSourcePlan(readSource('5.3.0'), '5.3.0'),
    ).data;
    const entryAt = (
      manifest: typeof v53,
      sourceType: 'worldbook' | 'regex' | 'script',
      sourceId: number | string,
    ) => manifest.entries.find((entry) => (
      entry.provenance === 'source-backed'
      && entry.sourceBinding.sourceType === sourceType
      && entry.sourceBinding.sourceId === sourceId
    ));

    expect(entryAt(v53, 'worldbook', 154)?.entryId)
      .toBe(entryAt(v52, 'worldbook', 154)?.entryId);
    expect(entryAt(v53, 'regex', '1a17b0eb-48a4-43a7-bcd2-0160eb72465f')?.entryId)
      .toBe('daoyuan.regex.mvu_statusbar');
    expect(v53.entries.filter((entry) => (
      entry.provenance === 'source-backed'
      && entry.sourceBinding.sourceType === 'worldbook'
      && entry.sourceBinding.sourceId >= 307
    ))).toHaveLength(13);
    expect(v53.entries.some((entry) => (
      entry.provenance === 'source-backed'
      && entry.sourceBinding.sourceName === '开局创造角色'
    ))).toBe(false);
  });

  it('keeps generated name-based candidates outside the reviewed authority', () => {
    const candidate = generateBuiltinEntryRegistryCandidate() as {
      reviewState: string;
      entries: unknown[];
    };

    expect(candidate.reviewState).toBe('candidate');
    expect(candidate.entries.length).toBeGreaterThan(0);
    expect(builtinEntryRegistrySchema.safeParse(candidate).success).toBe(false);
  });

  it('preserves v54 renamed identities but gives a repurposed source slot a new identity', () => {
    const manifests = (['5.3.0', '5.4.0'] as const).map((version) => (
      buildCardManifestFromSource(
        readSource(version),
        createReviewedCardManifestSourcePlan(readSource(version), version),
      ).data
    ));
    const entryAt = (versionIndex: number, sourceId: number) => (
      manifests[versionIndex]!.entries.find((entry) => (
        entry.provenance === 'source-backed'
        && entry.sourceBinding.sourceType === 'worldbook'
        && entry.sourceBinding.sourceId === sourceId
      ))
    );

    expect(entryAt(1, 116)?.entryId).toBe(entryAt(0, 116)?.entryId);
    expect(entryAt(1, 144)?.entryId).toBe(entryAt(0, 144)?.entryId);
    expect(entryAt(1, 319)).toMatchObject({
      entryId: 'daoyuan.worldbook.生成类',
      sourceBinding: { sourceName: '—— 生成类 ——' },
    });
    expect(entryAt(1, 319)?.entryId).not.toBe(entryAt(0, 319)?.entryId);
  });

  it('preserves v55 renamed identities and omits removed source entries', () => {
    const manifests = (['5.4.2', '5.5.0'] as const).map((version) => (
      buildCardManifestFromSource(
        readSource(version),
        createReviewedCardManifestSourcePlan(readSource(version), version),
      ).data
    ));
    const worldbookAt = (versionIndex: number, sourceId: number) => (
      manifests[versionIndex]!.entries.find((entry) => (
        entry.provenance === 'source-backed'
        && entry.sourceBinding.sourceType === 'worldbook'
        && entry.sourceBinding.sourceId === sourceId
      ))
    );
    for (const sourceId of [22, 110, 151, 285, 286, 336]) {
      expect(worldbookAt(1, sourceId)?.entryId).toBe(worldbookAt(0, sourceId)?.entryId);
      expect(worldbookAt(1, sourceId)).toBeDefined();
    }
    for (const sourceId of [13, 76, 107, 307, 308]) {
      expect(worldbookAt(0, sourceId)).toBeDefined();
      expect(worldbookAt(1, sourceId)).toBeUndefined();
    }
    for (const entryId of ['daoyuan.regex.mvu_statusbar', 'daoyuan.regex.吃鱼_mvu状态栏_v1_9_5']) {
      const entries = manifests.map((manifest) => manifest.entries.find((entry) => entry.entryId === entryId));
      const owners = manifests.map((manifest) => manifest.components.find((component) => component.memberEntryIds.includes(entryId))?.id);
      expect(owners[1]).toBe(owners[0]);
      expect(owners[1]).toBeDefined();
      expect(entries[1]).toBeDefined();
    }
  });

  it('fails closed when an exact reviewed locator drifts', () => {
    const source = readSource('5.2.0') as {
      data: { character_book: { entries: Array<{ id: number; comment: string }> } };
    };
    source.data.character_book.entries[227]!.comment = '[mvu_update] renamed';

    expect(() => createReviewedCardManifestSourcePlan(source, '5.2.0')).toThrow(
      ReviewedBuiltinEntrySourceError,
    );
  });

  it.each(['5.3.0', '5.4.2'] as const)('rejects changed inherited locators in %s', (coreVersion) => {
    const source = readSource(coreVersion) as {
      data: { character_book: { entries: Array<{ id: number; comment: string }> } };
    };
    const inheritedEntry = source.data.character_book.entries.find(({ id }) => id === 153);
    if (!inheritedEntry) throw new Error('Missing inherited fixture entry');
    inheritedEntry.comment = '详细人物:宋文（改名）';

    const plan = createReviewedCardManifestSourcePlan(source, coreVersion);
    expect(() => buildCardManifestFromSource(source, plan)).toThrow(
      CardManifestSourceCoverageError,
    );
  });
});
