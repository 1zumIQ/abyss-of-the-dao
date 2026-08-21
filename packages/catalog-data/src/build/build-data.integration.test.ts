import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { buildCatalogData } from './build-data';
import {
  buildCharacterData,
  parseVersionedCharacterOverlayMap,
  resolveCharacterOverlaysForVersion,
} from './data-cleaner';
import { loadExtractionConfig } from './extraction-config';
import {
  applySourcePortraitOverrides,
  decodeLegacySourcePortraits,
} from '../images/portrait-sources';
import {
  PUBLISHED_VERSION_KEYS,
  REGISTERED_VERSION_KEYS,
} from '@daoyuan/catalog/versioning';
import {
  AFFILIATIONS,
} from '@daoyuan/catalog/character/domain';
import { applauseCharacterRegistryCodec } from '@daoyuan/catalog/applause/domain';
import {
  CATALOG_CHANGELOG_SCHEMA_VERSION,
  DATASET_CHARACTER_SCHEMA_VERSION,
  DATASET_FORTUNE_INDEX_SCHEMA_VERSION,
  DATASET_INDEX_SCHEMA_VERSION,
  DATASET_LORE_FILE_SCHEMA_VERSION,
  DATASET_LORE_INDEX_SCHEMA_VERSION,
  catalogChangelogCodec,
  datasetCharacterCodec,
  datasetFortuneIndexCodec,
  datasetIndexCodec,
  datasetLoreFileCodec,
  datasetLoreIndexCodec,
  type DatasetIndex,
} from '@daoyuan/catalog-data/artifacts';
import {
  PUBLIC_APPLAUSE_CHARACTER_REGISTRY_SCHEMA_VERSION,
  publicApplauseCharacterRegistryCodec,
} from '@daoyuan/catalog-data/applause-registry';
import { monorepoRoot } from '@daoyuan/catalog-data/paths';
import { termSummaryFileCodec } from '@daoyuan/catalog-data/term-summary-contract';

const root = process.cwd();
const source49JsonPath = path.join(root, 'data/catalog/versions/v49/source.json');
const source50JsonPath = path.join(root, 'data/catalog/versions/v50/source.json');
const source51JsonPath = path.join(root, 'data/catalog/versions/v51/source.json');
const source52JsonPath = path.join(root, 'data/catalog/versions/v52/source.json');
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

function expectSingleImageField(data: ReturnType<typeof buildCharacterData>) {
  const recordsWithLegacyImages = data.characters.filter((item) => 'images' in item).map((item) => item.name);

  expect(recordsWithLegacyImages).toEqual([]);
}

describe('real data build', () => {
  it('extracts images and only keeps character entries', () => {
    const source49 = JSON.parse(fs.readFileSync(source49JsonPath, 'utf8')) as unknown;
    const source50 = JSON.parse(fs.readFileSync(source50JsonPath, 'utf8')) as unknown;
    const source51 = JSON.parse(fs.readFileSync(source51JsonPath, 'utf8')) as unknown;
    const source52 = JSON.parse(fs.readFileSync(source52JsonPath, 'utf8')) as unknown;
    const manualOverlays = parseVersionedCharacterOverlayMap(
      JSON.parse(fs.readFileSync(manualOverlayPath, 'utf8')) as unknown,
      'data/catalog/character-overrides.json',
    );
    const data49 = buildCharacterData(
      source49,
      applySourcePortraitOverrides(
        decodeLegacySourcePortraits(source49),
        manualOverlays.sourceImages.v49,
      ),
      new Date('2026-06-08T00:00:00.000Z'),
      resolveCharacterOverlaysForVersion({}, manualOverlays, 'v49'),
      'v49',
      manualOverlays.textReplacements,
      loadExtractionConfig('v49', extractionSettingPath),
    );
    const data50 = buildCharacterData(
      source50,
      applySourcePortraitOverrides(
        decodeLegacySourcePortraits(source50),
        manualOverlays.sourceImages.v50,
      ),
      new Date('2026-06-08T00:00:00.000Z'),
      resolveCharacterOverlaysForVersion({}, manualOverlays, 'v50'),
      'v50',
      manualOverlays.textReplacements,
      loadExtractionConfig('v50', extractionSettingPath),
    );
    const data51 = buildCharacterData(
      source51,
      applySourcePortraitOverrides(
        decodeLegacySourcePortraits(source51),
        manualOverlays.sourceImages.v51,
      ),
      new Date('2026-06-08T00:00:00.000Z'),
      resolveCharacterOverlaysForVersion({}, manualOverlays, 'v51'),
      'v51',
      manualOverlays.textReplacements,
      loadExtractionConfig('v51', extractionSettingPath),
    );
    const data52 = buildCharacterData(
      source52,
      applySourcePortraitOverrides(
        decodeLegacySourcePortraits(source52),
        manualOverlays.sourceImages.v52,
      ),
      new Date('2026-06-08T00:00:00.000Z'),
      resolveCharacterOverlaysForVersion({}, manualOverlays, 'v52'),
      'v52',
      manualOverlays.textReplacements,
      loadExtractionConfig('v52', extractionSettingPath),
    );

    expect(data49.sourceVersion).toBe('v49');
    expect(data50.sourceVersion).toBe('v50');
    expect(data51.sourceVersion).toBe('v51');
    expect(data52.sourceVersion).toBe('v52');
    expect(data49.characters.length).toBeGreaterThanOrEqual(130);
    expect(data50.characters.length).toBeGreaterThanOrEqual(140);
    expect(data51.characters.length).toBeGreaterThanOrEqual(140);
    expect(data52.characters.length).toBeGreaterThanOrEqual(140);
    expect(data49.characters.find((item) => item.name === '林若悠')?.image).toContain('https://');
    expect(data50.characters.find((item) => item.name === '林若悠')?.image).toContain('https://');
    expect(data51.characters.find((item) => item.name === '林若悠')?.image).toContain('https://');
    expect(data52.characters.find((item) => item.name === '林若悠')?.image).toContain('https://');
    expectSingleImageField(data49);
    expectSingleImageField(data50);
    expectSingleImageField(data51);
    expectSingleImageField(data52);
    expect(data49.stats.missingGenderCount).toBe(0);
    expect(data50.stats.missingGenderCount).toBe(0);
    expect(data51.stats.missingGenderCount).toBe(0);
    expect(data52.stats.missingGenderCount).toBe(0);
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
      image: expect.stringContaining('https://'),
    });
    expect(JSON.stringify(data51.characters)).not.toContain('候小妹');
    expect(data51.characters.find((item) => item.name === '侯小妹')).toMatchObject({
      sourceComment: '详细人物:侯小妹',
      realm: '筑基初期',
    });
    expect(data51.characters.find((item) => item.name === '白小纯')?.rawText).toContain('和侯小妹一起');
    expect(data51.characters.find((item) => item.name === '乔梦玉')).toBeTruthy();
    expect(data51.characters.find((item) => item.name === '白疏影')).toBeTruthy();
    expect(data49.characters.find((item) => item.name === '侯小妹')).toMatchObject({
      image: expect.stringContaining('https://'),
    });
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

    try {
      // Run the build in-process: spawning `pnpm build:data` adds a second
      // module-graph load whose cost multiplies under parallel turbo load.
      const logs: string[] = [];
      const logSpy = vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
        logs.push(args.map(String).join(' '));
      });
      try {
        await buildCatalogData({ outputRoot: testOutputRoot });
      } finally {
        logSpy.mockRestore();
      }
      const output = logs.join('\n');
      expect(output).toContain(
        `[dataset:v52] wrote ${path.relative(monorepoRoot, path.join(testOutputRoot, 'generated/catalog/v52/index.json'))}`,
      );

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
      const manifest = fs.readFileSync(path.join(testOutputRoot, 'generated/catalog/manifest.ts'), 'utf8');
      const indexManifest = fs.readFileSync(
        path.join(testOutputRoot, 'generated/catalog/index-manifest.ts'),
        'utf8',
      );
      const searchModulePath = path.join(
        testOutputRoot,
        'generated/catalog/search-manifest.mjs',
      );
      const searchModule = await import(
        pathToFileURL(searchModulePath).href
      ) as unknown as GeneratedSearchModule;

      expect(fs.existsSync(publicDataPath)).toBe(false);
      expect(output).toContain(
        `[applause-registry] wrote ${path.relative(monorepoRoot, publicRegistryPath)}`,
      );
      const sourceRegistry = applauseCharacterRegistryCodec.decode(readUnknownJson(
        path.join(monorepoRoot, 'packages/catalog/src/applause/domain/character-registry.json'),
      )).data;
      const publishedCharacterIds = new Set(PUBLISHED_VERSION_KEYS.flatMap((version) => (
        datasetIndexCodec.currentSchema.parse(readUnknownJson(
          path.join(testOutputRoot, `generated/catalog/${version}/index.json`),
        )).data.characters.map(({ id }) => id)
      )));
      expect(publicRegistryEnvelope.schemaVersion).toBe(
        PUBLIC_APPLAUSE_CHARACTER_REGISTRY_SCHEMA_VERSION,
      );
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
      expect(datasetIndexEnvelope.schemaVersion).toBe(DATASET_INDEX_SCHEMA_VERSION);
      expect(datasetIndex.sourceVersion).toBe('v52');
      expect(datasetIndex.stats.characterCount).toBe(datasetIndex.characters.length);
      expect(datasetIndex.characters.some((item) => item.name === '林若悠')).toBe(true);
      expect(linCharacterEnvelope.schemaVersion).toBe(DATASET_CHARACTER_SCHEMA_VERSION);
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
      expect(linCharacterFile.character).not.toHaveProperty('image');
      expect(linCharacterFile.character).not.toHaveProperty('imageSize');
      expect(linCharacterFile.character).not.toHaveProperty('imageOg');
      expect(linCharacterFile.character).not.toHaveProperty('imageOgSize');
      expect(linCharacterFile.character).not.toHaveProperty('imageThumb');
      expect(linCharacterFile.character).not.toHaveProperty('portraitVariants');
      expect(fs.existsSync(staleCharacterPath)).toBe(false);
      expect(linCharacterFile.character.images[0]?.width).toBeGreaterThan(0);
      expect(linCharacterFile.character.images[0]?.height).toBeGreaterThan(0);

      const linEntry = datasetIndex.characters.find((item) => item.name === '林若悠');
      expect(linEntry).toEqual({
        id: linCharacterFile.character.id,
        name: '林若悠',
        aliases: ['玉灵宫圣女', '空明幻体'],
        realmTier: linCharacterFile.character.realmTier,
      });
      expect(manifest).toContain(`${linEntry?.id}: () => import('./v52/characters/${linEntry?.id}.json')`);
      expect(manifest).not.toContain('datasetIndexLoaders');
      expect(manifest).not.toContain('export type DatasetIndex =');
      expect(manifest).not.toContain('jsonDefault<T>');
      expect(manifest).not.toContain('as T');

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
      expect(indexManifest.match(/^export /gm)).toHaveLength(2);
      expect(indexManifest).toContain(
        `APPLAUSE_FEATURED_TOP_DATASET_FINGERPRINT = '${expectedFingerprint}'`,
      );
      for (const version of REGISTERED_VERSION_KEYS) {
        expect(indexManifest).toContain(`${version}: () => import('./${version}/index.json')`);
      }

      const loreIndexEnvelope = datasetLoreIndexCodec.currentSchema.parse(readUnknownJson(
        path.join(testOutputRoot, 'generated/catalog/v52/lore/index.json'),
      ));
      const loreIndex = loreIndexEnvelope.data;
      expect(output).toContain(
        `[lore:v52] wrote ${path.relative(monorepoRoot, path.join(testOutputRoot, 'generated/catalog/v52/lore/index.json'))}`,
      );
      expect(loreIndexEnvelope.schemaVersion).toBe(DATASET_LORE_INDEX_SCHEMA_VERSION);
      expect(loreIndex.sourceVersion).toBe('v52');
      expect(loreIndex.stats.loreCount).toBe(loreIndex.entries.length);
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
      expect(loreFileEnvelope.schemaVersion).toBe(DATASET_LORE_FILE_SCHEMA_VERSION);
      expect(loreFile).toMatchObject({
        sourceVersion: 'v52',
        entry: { id: realmEntry?.id, category: '境界体系', title: '境界' },
      });
      expect(loreFile.entry.rawText.length).toBeGreaterThan(0);
      expect(manifest).toContain("v52: () => import('./v52/lore/index.json')");
      expect(manifest).toContain(`${realmEntry?.id}: () => import('./v52/lore/${realmEntry?.id}.json')`);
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
      expect(fortuneEnvelope.schemaVersion).toBe(DATASET_FORTUNE_INDEX_SCHEMA_VERSION);
      expect(fortuneEnvelope.data.sourceVersion).toBe('v52');
      expect(fortuneEnvelope.data.stats.fortuneCount).toBe(fortuneEnvelope.data.fortunes.length);

      const termSummaryEnvelope = termSummaryFileCodec.decode(readUnknownJson(
        path.join(testOutputRoot, 'generated/catalog/v52/term-summaries.json'),
      ));
      expect(termSummaryEnvelope.data.version).toBe('v52');
      expect(termSummaryEnvelope.data.records['character:林若悠']?.summary).toBe(
        '玉灵宫圣女，空明幻体令她虚实难测，迷糊又常迷路。',
      );
      expect(manifest).toContain("v52: () => import('./v52/term-summaries.json')");

      const changelogEnvelope = catalogChangelogCodec.currentSchema.parse(readUnknownJson(
        path.join(testOutputRoot, 'generated/catalog/changelog.json'),
      ));
      expect(changelogEnvelope.schemaVersion).toBe(CATALOG_CHANGELOG_SCHEMA_VERSION);
      expect(changelogEnvelope.data.entries).toHaveLength(REGISTERED_VERSION_KEYS.length);
    } finally {
      fs.rmSync(testOutputRoot, { recursive: true, force: true });
    }
  }, 120_000);
});
