import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { buildCatalogData } from './build-data';
import {
  buildCharacterData,
  parseVersionedCharacterOverlayMap,
  resolveCharacterOverlaysForVersion,
} from './data-cleaner';
import { loadExtractionConfig } from './extraction-config';
import {
  PUBLISHED_VERSION_KEYS,
  REGISTERED_VERSION_KEYS,
} from '@daoyuan/catalog/versioning';
import {
  AFFILIATIONS,
} from '@daoyuan/catalog/character/domain';
import { applauseCharacterRegistryCodec } from '@daoyuan/catalog/applause/domain';
import { catalogSearchManifestCodec } from '@daoyuan/catalog/search';
import {
  catalogChangelogCodec,
  datasetCharacterCodec,
  datasetFortuneIndexCodec,
  datasetIndexCodec,
  datasetLoreFileCodec,
  datasetLoreIndexCodec,
  type DatasetIndex,
} from '@daoyuan/catalog-data/artifacts';
import { publicApplauseCharacterRegistryCodec } from '../applause/applause-character-registry';
import { monorepoRoot } from '@daoyuan/catalog-data/paths';
import { termSummaryFileCodec } from '@daoyuan/catalog-data/term-summaries';

const root = process.cwd();
const manualOverlayPath = path.join(root, 'data/catalog/character-overrides.json');
const extractionSettingPath = path.join(root, 'data/catalog/extraction-settings.json');

type GeneratedSearchModule = Readonly<{
  catalogSearchManifestLoaders: Record<string, () => Promise<Uint8Array>>;
  catalogSearchArtifactLoaders: Record<
    string,
    Record<string, Record<string, () => Promise<Uint8Array>>>
  >;
}>;

function readUnknownJson(filePath: string): unknown {
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
}

const timestampedArtifactCodecs = {
  'index.json': datasetIndexCodec,
  'lore/index.json': datasetLoreIndexCodec,
  'fortunes/index.json': datasetFortuneIndexCodec,
  'search/manifest.json': catalogSearchManifestCodec,
} as const;

function generatedTreeHashes(generatedRoot: string): Record<string, string> {
  const timestamps = new Map<string, string>();
  const timestampedPaths = new Map(REGISTERED_VERSION_KEYS.flatMap((version) => (
    Object.entries(timestampedArtifactCodecs).map(([file, codec]) => {
      const relativePath: string = `catalog/${version}/${file}`;
      return [relativePath, { version, codec }] as const;
    })
  )));
  return Object.fromEntries(fs.readdirSync(generatedRoot, {
    recursive: true, withFileTypes: true,
  }).filter((entry) => !entry.isDirectory()).map((entry) => {
    const filePath = path.join(entry.parentPath, entry.name);
    const relativePath = path.relative(generatedRoot, filePath).split(path.sep).join('/');
    let contents: string | Buffer = fs.readFileSync(filePath);
    const timestamped = timestampedPaths.get(relativePath);
    if (timestamped) {
      const value: unknown = JSON.parse(contents.toString('utf8'));
      if (!contents.equals(Buffer.from(`${JSON.stringify(value, null, 2)}\n`))) {
        throw new Error(`Unexpected generated JSON format: ${relativePath}`);
      }
      const { generatedAt } = timestamped.codec.decode(value).data;
      const previous = timestamps.get(timestamped.version);
      if (previous !== undefined && previous !== generatedAt) {
        throw new Error(`Inconsistent generatedAt in ${timestamped.version}: ${relativePath}`);
      }
      timestamps.set(timestamped.version, generatedAt);
      // Validate with the owning codec, then retain the raw fields: parsing
      // would otherwise strip unknown metadata that must also match.
      const envelope = z.looseObject({
        data: z.record(z.string(), z.unknown()),
      }).parse(value);
      contents = JSON.stringify({
        ...envelope,
        data: { ...envelope.data, generatedAt: undefined },
      });
    }
    return [relativePath, createHash('sha256').update(contents).digest('hex')];
  }));
}

describe('generated artifact freshness', () => {
  function fixture(generatedAt: string) {
    return {
      'catalog/manifest.ts': 'export const versions = ["v52"];\n',
      'catalog/v52/search/characters.orama.json': '{"documents":[]}\n',
      'catalog/v52/index.json': `${JSON.stringify({
        ...datasetIndexCodec.encode({
          sourceVersion: 'v52', generatedAt,
          stats: {
            sourceEntries: 0, characterCount: 0, imageCount: 0,
            excludedEntries: 0, namelessCount: 0, missingGenderCount: 0,
            missingRealmCount: 0, missingImageCount: 0,
          },
          characters: [],
        }),
        metadata: { generatedAt: 'preserved' },
      }, null, 2)}\n`,
      'catalog/v52/fortunes/index.json': `${JSON.stringify(datasetFortuneIndexCodec.encode({
        sourceVersion: 'v52', generatedAt,
        stats: {
          fortuneCount: 0,
          byCategory: {
            true: 0, restricted: 0, female: 0, neutral: 0, male: 0,
            'heavy-female': 0, heavy: 0,
          },
        },
        categories: [], fortunes: [],
      }), null, 2)}\n`,
    };
  }

  function hashFixture(files: Record<string, string>) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-freshness-'));
    try {
      for (const [file, contents] of Object.entries(files)) {
        const pathname = path.join(directory, file);
        fs.mkdirSync(path.dirname(pathname), { recursive: true });
        fs.writeFileSync(pathname, contents);
      }
      return generatedTreeHashes(directory);
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  }

  it('ignores only consistent per-version generation timestamps', () => {
    expect(hashFixture(fixture('1970-01-01T00:00:00.000Z')))
      .toEqual(hashFixture(fixture('2026-10-14T00:00:00.000Z')));
  });

  it.each(['missing', 'stale', 'content', 'metadata'] as const)('detects %s drift', (kind) => {
    const original = fixture('1970-01-01T00:00:00.000Z');
    const changed: Record<string, string> = { ...original };
    if (kind === 'missing') delete changed['catalog/manifest.ts'];
    if (kind === 'stale') changed['public/stale.json'] = '{}';
    if (kind === 'content') changed['catalog/v52/search/characters.orama.json'] = '{"documents":[1]}\n';
    if (kind === 'metadata') {
      changed['catalog/v52/index.json'] = original['catalog/v52/index.json']
        .replace('preserved', 'changed');
    }
    expect(hashFixture(changed)).not.toEqual(hashFixture(original));
  });

  it('rejects partial timestamp updates within a version', () => {
    const files = fixture('1970-01-01T00:00:00.000Z');
    files['catalog/v52/index.json'] = files['catalog/v52/index.json']
      .replace('1970-01-01T00:00:00.000Z', '2026-10-14T00:00:00.000Z');
    expect(() => hashFixture(files)).toThrow('Inconsistent generatedAt in v52');
  });

  it('rejects byte-only JSON formatting drift', () => {
    const files = fixture('1970-01-01T00:00:00.000Z');
    files['catalog/v52/index.json'] = files['catalog/v52/index.json']
      .replace('preserved', 'pr\\u0065served');
    expect(() => hashFixture(files)).toThrow('Unexpected generated JSON format');
  });
});

function expectImageAgnosticCharacters(data: ReturnType<typeof buildCharacterData>) {
  for (const character of data.characters) {
    expect(character).not.toHaveProperty('image');
    expect(character).not.toHaveProperty('images');
    expect(character).not.toHaveProperty('portraitVariants');
  }
  expect(data.stats).not.toHaveProperty('imageCount');
  expect(data.stats).not.toHaveProperty('femalePortraitVariantCount');
  expect(data.stats).not.toHaveProperty('missingImageCount');
}

describe('real data build', () => {
  it('extracts image-agnostic identity and content for character entries', () => {
    const manualOverlays = parseVersionedCharacterOverlayMap(
      JSON.parse(fs.readFileSync(manualOverlayPath, 'utf8')) as unknown,
      'data/catalog/character-overrides.json',
    );
    const versions = ['v49', 'v50', 'v51', 'v52'] as const;
    const coreVersions = ['4.9.0', '5.0.0', '5.1.0', '5.2.0'] as const;
    const datasets = versions.map((version, index) => {
      const data = buildCharacterData(
        readUnknownJson(path.join(root, 'data/cards', coreVersions[index]!, 'source.json')),
        new Date('2026-06-08T00:00:00.000Z'),
        resolveCharacterOverlaysForVersion({}, manualOverlays, version),
        version,
        manualOverlays.textReplacements,
        loadExtractionConfig(version, extractionSettingPath),
      );
      expect(data.sourceVersion).toBe(version);
      expect(data.characters.length).toBeGreaterThanOrEqual(version === 'v49' ? 130 : 140);
      expectImageAgnosticCharacters(data);
      expect(data.stats.missingGenderCount).toBe(0);
      return data;
    });
    const [data49, data50, data51, data52] = datasets as [
      ReturnType<typeof buildCharacterData>, ReturnType<typeof buildCharacterData>,
      ReturnType<typeof buildCharacterData>, ReturnType<typeof buildCharacterData>,
    ];
    expect(data51.stats.missingRealmCount).toBe(0);
    expect(data52.stats.missingRealmCount).toBe(0);
    for (const data of [data49, data50, data51, data52]) {
      const dayan = data.characters.find((item) => item.name === '大衍');
      expect(dayan).toMatchObject({
        gender: '女',
      });
      expect(dayan?.rawText).toContain('老妪');
    }
    expect(data52.characters.length).toBeLessThanOrEqual(180);
    expect(
      data51.characters.some((item) => item.name !== '孔灵月' && /地点|势力|物品|灵宠|秘境/.test(item.sourceComment)),
    ).toBe(false);
    expect(data51.characters.find((item) => item.name === '林若悠')).toMatchObject({
      realmTier: '玄仙境',
    });
    expect(JSON.stringify(data51.characters)).not.toContain('候小妹');
    expect(data51.characters.find((item) => item.name === '侯小妹')).toMatchObject({
      sourceComment: '详细人物:侯小妹',
      realm: '筑基初期',
    });
    expect(data51.characters.find((item) => item.name === '白小纯')?.rawText).toContain('和侯小妹一起');
    expect(data51.characters.find((item) => item.name === '乔梦玉')).toBeTruthy();
    expect(data51.characters.find((item) => item.name === '白疏影')).toBeTruthy();
    expect(data49.characters.find((item) => item.name === '侯小妹')).toBeTruthy();
    expect(data51.characters.find((item) => item.name === '苏媚')).toMatchObject({
      affiliation: '合欢宗、南梁古国',
      affiliations: ['合欢宗', '南梁古国'],
    });
    expect(data51.characters.find((item) => item.name === '萧婉儿')).toMatchObject({
      affiliation: '南梁古国',
      affiliations: ['南梁古国'],
    });
    expect(data51.characters.find((item) => item.name === '李牧')).toMatchObject({
      affiliation: '大周仙朝',
      affiliations: ['大周仙朝'],
    });
    expect(data51.characters.find((item) => item.name === '孔灵月')).toMatchObject({
      affiliation: '五色孔雀族',
      affiliations: ['五色孔雀族'],
      realm: '八阶初期妖帝',
      realmTier: '大乘期',
    });
    expect(data51.characters.find((item) => item.name === '苏千媚')).toMatchObject({
      affiliation: '九尾天狐族',
      affiliations: ['九尾天狐族'],
      realm: '八阶后期妖帝',
      realmTier: '大乘期',
    });
    expect(data51.characters.find((item) => item.name === '长孙镜华')).toMatchObject({
      affiliation: '柳蛇族',
      affiliations: ['柳蛇族'],
      realm: '四阶初期妖王',
      realmTier: '元婴期',
    });
    expect(data51.characters.find((item) => item.name === '袁琪')).toMatchObject({
      affiliation: '神猿族',
      affiliations: ['神猿族'],
      realm: '六阶后期妖尊',
      realmTier: '炼虚期',
    });
    expect(data52.characters.find((item) => item.name === '姜梦')).toMatchObject({
      realm: '炼虚后期',
      realmTier: '炼虚期',
    });
    expect(data52.characters.find((item) => item.name === '魏喑')).toMatchObject({
      affiliation: '人道盟、散修',
      affiliations: ['散修'],
    });
    expect(data52.characters.find((item) => item.name === '代安池')).toMatchObject({
      affiliation: '豪猫族、散修',
      affiliations: ['散修'],
    });
    const allowedAffiliations = new Set<string>(AFFILIATIONS);
    expect(allowedAffiliations.has('人道盟')).toBe(false);
    expect(allowedAffiliations.has('豪猫族')).toBe(false);
    expect(
      data52.characters
        .filter((item) => !(item.affiliations ?? [item.affiliation]).some((affiliation) => allowedAffiliations.has(affiliation)))
        .map((item) => ({ name: item.name, affiliation: item.affiliation, affiliations: item.affiliations })),
    ).toEqual([]);
    for (const data of [data49, data50, data51]) {
      expect(data.characters.find((item) => item.name === '柳青螭')).toMatchObject({
        realm: '八阶大圆满',
        realmTier: '大乘期',
      });
    }
    for (const data of [data49, data50, data51]) {
      expect(data.characters.find((item) => item.name === '朱离')).toMatchObject({
        realm: '化神后期',
        realmTier: '化神期',
      });
      expect(data.characters.find((item) => item.name === '王林')).toMatchObject({
        realm: '金丹后期',
        realmTier: '金丹期',
      });
      expect(data.characters.find((item) => item.name === '红蝶')).toMatchObject({
        realm: '金丹大圆满',
        realmTier: '金丹期',
      });
    }
    expect(data51.characters.filter((item) => item.affiliations?.includes('妖族')).map((item) => item.name)).toEqual([]);
    expect(data52.characters.filter((item) => item.affiliations?.includes('妖族')).map((item) => item.name)).toEqual([]);
  });

  it('writes dataset module artifacts and removes stale dataset character files', async () => {
    // A unique output root keeps concurrent parallel turbo test runs (and the
    // pre-commit check:affected gate) from deleting each other's build state.
    fs.mkdirSync(path.join(root, '.next'), { recursive: true });
    const testOutputRoot = fs.mkdtempSync(path.join(root, '.next/tmp-datasets-test-'));

    const staleCharacterPath = path.join(testOutputRoot, 'generated/catalog/v52/characters/999999.json');
    fs.mkdirSync(path.dirname(staleCharacterPath), { recursive: true });
    fs.writeFileSync(staleCharacterPath, '{"stale":true}\n', 'utf8');

    // Newly registered card inputs may not have Git history before their first
    // commit. Timestamp policy is tested separately; this test proves artifacts.
    vi.stubEnv('SOURCE_DATE_EPOCH', '0');
    try {
      // Run the build in-process: spawning `pnpm build:data` adds a second
      // module-graph load whose cost multiplies under parallel turbo load.
      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
      try {
        await buildCatalogData({ outputRoot: testOutputRoot });
      } finally {
        logSpy.mockRestore();
      }
      const publicDataPath = path.join(testOutputRoot, 'public/data');
      const publicRegistryPath = path.join(testOutputRoot, 'generated/public/applause-character-registry.json');
      const publicRegistryEnvelope = publicApplauseCharacterRegistryCodec.currentSchema.parse(
        readUnknownJson(publicRegistryPath),
      );
      const publicRegistry = publicRegistryEnvelope.data;
      const datasetIndexEnvelope = datasetIndexCodec.currentSchema.parse(readUnknownJson(
        path.join(testOutputRoot, 'generated/catalog/v52/index.json'),
      ));
      const datasetIndex = datasetIndexEnvelope.data;
      const linCharacterEnvelope = datasetCharacterCodec.currentSchema.parse(readUnknownJson(
        path.join(testOutputRoot, 'generated/catalog/v52/characters/2.json'),
      ));
      const linCharacterFile = linCharacterEnvelope.data;
      const manifest = await import(pathToFileURL(
        path.join(testOutputRoot, 'generated/catalog/manifest.ts'),
      ).href) as typeof import('../../generated/catalog/manifest');
      const indexManifest = await import(pathToFileURL(
        path.join(testOutputRoot, 'generated/catalog/index-manifest.ts'),
      ).href) as typeof import('../../generated/catalog/index-manifest');
      const searchModulePath = path.join(
        testOutputRoot,
        'generated/catalog/search-manifest.mjs',
      );
      const searchModule = await import(
        pathToFileURL(searchModulePath).href
      ) as unknown as GeneratedSearchModule;

      expect(fs.existsSync(publicDataPath)).toBe(false);
      const sourceRegistry = applauseCharacterRegistryCodec.decode(readUnknownJson(
        path.join(monorepoRoot, 'packages/catalog/src/applause/domain/character-registry.json'),
      )).data;
      const publishedCharacterIds = new Set(PUBLISHED_VERSION_KEYS.flatMap((version) => (
        datasetIndexCodec.currentSchema.parse(readUnknownJson(
          path.join(testOutputRoot, `generated/catalog/${version}/index.json`),
        )).data.characters.map(({ id }) => id)
      )));
      expect(publicRegistry).toEqual({
        characters: Object.fromEntries(
          sourceRegistry.characters
            .filter((entry) => (
              entry.status === 'active'
              && publishedCharacterIds.has(entry.characterId)
            ))
            .map((entry) => [entry.name, entry.characterId]),
        ),
      });
      expect(publicRegistry.characters.林若悠).toBe(2);
      expect(datasetIndex.sourceVersion).toBe('v52');
      expect(datasetIndex.characters.some((item) => item.name === '林若悠')).toBe(true);
      expect(linCharacterFile).toMatchObject({
        sourceVersion: 'v52',
        character: {
          name: '林若悠',
          aliases: ['玉灵宫圣女', '空明幻体'],
          images: [{
            theme: expect.any(String),
            tags: expect.any(Array),
            url: expect.stringContaining('https://'),
            width: expect.any(Number),
            height: expect.any(Number),
            blurDataURL: expect.stringMatching(/^data:image\/webp;base64,/u),
            og: {
              url: expect.stringMatching(/\.og\.[a-f0-9]{10}\.jpg$/),
              width: expect.any(Number),
              height: expect.any(Number),
            },
          }],
        },
      });
      expect(fs.existsSync(staleCharacterPath)).toBe(false);

      const linEntry = datasetIndex.characters.find((item) => item.name === '林若悠');
      expect(linEntry).toEqual({
        id: linCharacterFile.character.id,
        name: '林若悠',
        aliases: ['玉灵宫圣女', '空明幻体'],
        realmTier: linCharacterFile.character.realmTier,
      });
      await expect(manifest.datasetCharacterLoaders.v52[linEntry!.id]!())
        .resolves.toEqual(linCharacterEnvelope);

      const indexes = new Map<(typeof REGISTERED_VERSION_KEYS)[number], DatasetIndex>(
        REGISTERED_VERSION_KEYS.map((version) => [
          version,
          datasetIndexCodec.currentSchema.parse(readUnknownJson(
            path.join(testOutputRoot, `generated/catalog/${version}/index.json`),
          )).data,
        ]),
      );
      const fingerprintTuples = PUBLISHED_VERSION_KEYS.flatMap((version) => (
        [...(indexes.get(version)?.characters ?? [])]
          .sort((left, right) => left.id - right.id)
          .map(({ id, name, realmTier }) => [version, id, name, realmTier])
      ));
      const expectedFingerprint = createHash('sha256')
        .update(JSON.stringify(fingerprintTuples))
        .digest('hex');
      expect(indexManifest.APPLAUSE_FEATURED_TOP_DATASET_FINGERPRINT).toBe(expectedFingerprint);
      for (const version of REGISTERED_VERSION_KEYS) {
        const loaded = datasetIndexCodec.decode(await indexManifest.datasetIndexLoaders[version]());
        expect(loaded.data).toEqual(indexes.get(version));
      }

      const loreIndexEnvelope = datasetLoreIndexCodec.currentSchema.parse(readUnknownJson(
        path.join(testOutputRoot, 'generated/catalog/v52/lore/index.json'),
      ));
      const loreIndex = loreIndexEnvelope.data;
      expect(loreIndex.sourceVersion).toBe('v52');
      expect(loreIndex.stats.loreCount).toBeGreaterThan(0);

      const realmEntry = loreIndex.entries.find((item) => item.title === '境界');
      expect(realmEntry?.category).toBe('境界体系');
      expect(realmEntry?.keys).toEqual([]);
      expect(realmEntry?.searchText).toContain('境界');

      const guanghanEntry = loreIndex.entries.find((item) => item.title === '广寒宫');
      expect(guanghanEntry?.category).toBe('势力');
      expect(guanghanEntry?.keys).toContain('广寒宫');
      expect(guanghanEntry?.searchText).toContain('广寒宫');
      expect(loreIndex.entries.find((item) => item.title === 'DC点数判定')?.category).toBe('数值体系');
      expect(loreIndex.entries.find((item) => item.title === '妖族')?.category).toBe('种族');
      expect(loreIndex.entries.find((item) => item.title === '死亡')?.category).toBe('叙事机制');
      expect(loreIndex.entries.find((item) => item.title === '丹器体系')?.category).toBe('炼丹炼器');
      expect(loreIndex.entries.find((item) => item.title === '合理性审查')?.category).toBe('其它底层机制');
      expect(loreIndex.entries.find((item) => item.title === '[mvu_update]')).toBeUndefined();
      expect(loreIndex.entries.find((item) => item.title === '变量列表')).toBeUndefined();

      const loreFileEnvelope = datasetLoreFileCodec.currentSchema.parse(readUnknownJson(
        path.join(testOutputRoot, `generated/catalog/v52/lore/${realmEntry?.id}.json`),
      ));
      const loreFile = loreFileEnvelope.data;
      expect(loreFile).toMatchObject({
        sourceVersion: 'v52',
        entry: { id: realmEntry?.id, category: '境界体系', title: '境界' },
      });
      expect(loreFile.entry.rawText.length).toBeGreaterThan(0);
      await expect(manifest.datasetLoreIndexLoaders.v52()).resolves.toEqual(loreIndexEnvelope);
      await expect(manifest.datasetLoreLoaders.v52[realmEntry!.id]!())
        .resolves.toEqual(loreFileEnvelope);
      const [searchManifestBytes, characterSearchBytes] = await Promise.all([
        searchModule.catalogSearchManifestLoaders.v52!(),
        searchModule.catalogSearchArtifactLoaders.v52!.characters!.orama!(),
      ]);
      expect(Buffer.from(searchManifestBytes)).toEqual(fs.readFileSync(
        path.join(testOutputRoot, 'generated/catalog/v52/search/manifest.json'),
      ));
      expect(Buffer.from(characterSearchBytes)).toEqual(fs.readFileSync(
        path.join(testOutputRoot, 'generated/catalog/v52/search/characters.orama.json'),
      ));

      const fortuneEnvelope = datasetFortuneIndexCodec.currentSchema.parse(readUnknownJson(
        path.join(testOutputRoot, 'generated/catalog/v52/fortunes/index.json'),
      ));
      expect(fortuneEnvelope.data.sourceVersion).toBe('v52');
      await expect(manifest.datasetFortuneIndexLoaders.v52()).resolves.toEqual(fortuneEnvelope);

      const termSummaryEnvelope = termSummaryFileCodec.decode(readUnknownJson(
        path.join(testOutputRoot, 'generated/catalog/v52/term-summaries.json'),
      ));
      expect(termSummaryEnvelope.data.version).toBe('v52');
      expect(termSummaryEnvelope.data.records['character:林若悠']?.summary).toContain('玉灵宫');
      expect(termSummaryFileCodec.decode(await manifest.termSummaryLoaders.v52()))
        .toEqual(termSummaryEnvelope);

      const changelogEnvelope = catalogChangelogCodec.currentSchema.parse(readUnknownJson(
        path.join(testOutputRoot, 'generated/catalog/changelog.json'),
      ));
      expect(changelogEnvelope.data.entries).toHaveLength(REGISTERED_VERSION_KEYS.length);

      expect(
        generatedTreeHashes(path.join(root, 'generated')),
        'Catalog Data is stale. Run pnpm build:data and commit the generated changes.',
      )
        .toEqual(generatedTreeHashes(path.join(testOutputRoot, 'generated')));
    } finally {
      vi.unstubAllEnvs();
      fs.rmSync(testOutputRoot, { recursive: true, force: true });
    }
  }, 120_000);
});
