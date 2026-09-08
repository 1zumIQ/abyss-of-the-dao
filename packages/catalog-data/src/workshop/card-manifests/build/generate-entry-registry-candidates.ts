import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { catalogDataPath } from '@daoyuan/catalog-data/paths';
import {
  CARD_MANIFEST_CATALOG_VERSIONS,
  type CardManifestCatalogVersion,
} from '@daoyuan/catalog-data/workshop-card-manifests';
import { cardSourceJsonSchema } from './source-builder';
import { BUILTIN_ENTRY_REGISTRY } from './builtin-entry-registry';

const CHARACTER_ENTRY_IDS = new Map<string, string>([
  ['人物详情:金玉满', 'daoyuan.character.金玉满'],
  ['人物详情:小翠', 'daoyuan.character.小翠'],
  ['人物详情:万金柝', 'daoyuan.character.万金柝'],
  ['人物详情:万璇玑', 'daoyuan.character.万璇玑'],
  ['人物详情：百铃', 'daoyuan.character.百铃'],
  ['人物详情：桃幽', 'daoyuan.character.桃幽'],
  ['人物详情：颜小落', 'daoyuan.character.颜小落'],
  ['人物详情：桃夭诺', 'daoyuan.character.桃夭诺'],
]);

const ENTRY_ID_OVERRIDES = new Map<string, string>([
  ['worldbook:[mvu_update]', 'daoyuan.worldbook.mvu_update'],
  ['worldbook:变量列表', 'daoyuan.worldbook.变量列表'],
  ['worldbook:[mvu_update]变量输出格式', 'daoyuan.worldbook.mvu_update_变量输出格式'],
  ['worldbook:[mvu_update]变量输出格式强调', 'daoyuan.worldbook.mvu_update_变量输出格式强调'],
  ['worldbook:[initvar] 初始', 'daoyuan.worldbook.initvar_初始'],
  ['regex:MVU状态栏', 'daoyuan.regex.mvu_statusbar'],
]);

const MVU_WORLD_BOOK_NAMES = new Set([
  '[mvu_update]',
  '变量列表',
  '[mvu_update]变量输出格式',
  '[mvu_update]变量输出格式强调',
  '[initvar] 初始',
]);

const MVU_REGEX_NAMES = new Set([
  '[美化]变量更新中',
  '[不发送]去除变量更新',
  '[美化]完整变量更新',
]);

const XUANTIAN_REALM_WORLD_BOOK_NAMES = new Set([
  '-内容控制开关-玄天界 (二选一)',
  '玄天界介绍',
  '玄天界主要势力与组织',
  '玄天界关键人物',
  '玄天界核心规则',
  '玄天界周期性秘境',
  '玄天界前期保护机制',
  '玄天界宗门生成',
  '玄天界城市生成',
  '玄天界宗门体系',
  '玄天界灵石体系',
]);

const IMMORTAL_REALM_WORLD_BOOK_NAMES = new Set([
  '-内容控制开关-仙界 (二选一)',
  '仙界介绍',
  '仙界核心区域',
  '仙界特殊区域',
  '仙界天骄大比',
  '仙界飞升',
  '仙界关键人物',
  '仙界宗门生成',
]);

const TREASURE_WORLD_BOOK_NAMES = new Set([
  '势力详情:万宝楼',
  '势力详情:黑金阁',
  '人物详情:金玉满',
  '人物详情:小翠',
  '人物详情:万金柝',
  '人物详情:万璇玑',
  '人物详情：百铃',
]);

const PEACH_BLOSSOM_WORLD_BOOK_NAMES = new Set([
  '势力详情：桃花宗',
  '人物详情：桃幽',
  '人物详情：颜小落',
  '人物详情：桃夭诺',
]);

type SourceLocator = Readonly<{
  sourceType: 'worldbook' | 'regex';
  sourceId: number | string;
  sourceName: string;
}>;

type CandidateIdentity = {
  entryId: string;
  kind: 'worldbook' | 'character' | 'regex';
  componentId: string;
  occurrences: Array<Readonly<{
    catalogVersion: CardManifestCatalogVersion;
    sourceLocator: SourceLocator;
  }>>;
};

function createCandidateSlug(sourceName: string): string {
  const slug = sourceName
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}]+/gu, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
  if (!slug) throw new Error(`Cannot propose an entryId for ${JSON.stringify(sourceName)}`);
  return slug;
}

function candidateEntryId(kind: CandidateIdentity['kind'], sourceName: string): string {
  const characterEntryId = CHARACTER_ENTRY_IDS.get(sourceName);
  if (kind === 'character' && characterEntryId) return characterEntryId;
  const override = ENTRY_ID_OVERRIDES.get(`${kind}:${sourceName}`);
  if (override) return override;
  return `daoyuan.${kind}.${createCandidateSlug(sourceName)}`;
}

function classifyWorldBook(sourceName: string): Readonly<{
  kind: 'worldbook' | 'character';
  componentId: string;
}> {
  const kind = CHARACTER_ENTRY_IDS.has(sourceName) ? 'character' : 'worldbook';
  if (MVU_WORLD_BOOK_NAMES.has(sourceName)) {
    return { kind, componentId: 'daoyuan.worldbook.core.mvu' };
  }
  if (sourceName === '合理性审查') {
    return { kind, componentId: 'daoyuan.logic_review' };
  }
  if (XUANTIAN_REALM_WORLD_BOOK_NAMES.has(sourceName)) {
    return { kind, componentId: 'daoyuan.realm.xuantian' };
  }
  if (IMMORTAL_REALM_WORLD_BOOK_NAMES.has(sourceName)) {
    return { kind, componentId: 'daoyuan.realm.immortal' };
  }
  if (sourceName === '玄天界动态人物相遇') {
    return { kind, componentId: 'daoyuan.encounter.xuantian' };
  }
  if (sourceName === '仙界动态人物相遇') {
    return { kind, componentId: 'daoyuan.encounter.immortal' };
  }
  if (TREASURE_WORLD_BOOK_NAMES.has(sourceName)) {
    return { kind, componentId: 'daoyuan.聚宝乾坤' };
  }
  if (PEACH_BLOSSOM_WORLD_BOOK_NAMES.has(sourceName)) {
    return { kind, componentId: 'daoyuan.桃花灼灼' };
  }
  return { kind, componentId: 'daoyuan.worldbook.core' };
}

function classifyRegex(sourceName: string): string {
  if (sourceName === 'MVU状态栏') {
    return 'daoyuan.regex.core.mvu.statusbar';
  }
  if (MVU_REGEX_NAMES.has(sourceName)) {
    return 'daoyuan.worldbook.core.mvu';
  }
  if (sourceName === '不输出思考') {
    return 'daoyuan.logic_review';
  }
  if (sourceName === '开局创造人物2') {
    return 'daoyuan.character_creator';
  }
  return 'daoyuan.regex.core';
}

function logicalIdentityKey(locator: SourceLocator): string {
  if (
    locator.sourceType === 'regex'
    && (locator.sourceName === 'MVU状态栏' || locator.sourceName === '开局创造人物2')
  ) {
    return `approved-regex-rotation:${locator.sourceName}`;
  }
  return [locator.sourceType, locator.sourceId, locator.sourceName].join(':');
}

function locatorKey(locator: SourceLocator): string {
  return [locator.sourceType, locator.sourceId, locator.sourceName].join(':');
}

function readSource(catalogVersion: CardManifestCatalogVersion) {
  const rawSource: unknown = JSON.parse(fs.readFileSync(
    catalogDataPath(`data/catalog/versions/${catalogVersion}/source.json`),
    'utf8',
  ));
  return cardSourceJsonSchema.parse(rawSource);
}

export function generateBuiltinEntryRegistryCandidate(): unknown {
  const identities = new Map<string, CandidateIdentity>();
  const entryIdOwners = new Map<string, string>();
  const reviewedLocators = new Map(BUILTIN_ENTRY_REGISTRY.entries.flatMap((entry) => (
    entry.bindings.map((binding) => [locatorKey(binding.sourceLocator), entry] as const)
  )));

  const addOccurrence = (
    catalogVersion: CardManifestCatalogVersion,
    sourceLocator: SourceLocator,
    classification: Readonly<{
      kind: CandidateIdentity['kind'];
      componentId: string;
    }>,
  ): void => {
    const reviewed = reviewedLocators.get(locatorKey(sourceLocator));
    const identityKey = reviewed?.entryId ?? logicalIdentityKey(sourceLocator);
    const entryId = reviewed?.entryId
      ?? candidateEntryId(classification.kind, sourceLocator.sourceName);
    const kind = reviewed?.kind ?? classification.kind;
    const componentId = reviewed?.componentId ?? classification.componentId;
    const existingIdentity = identities.get(identityKey);
    if (existingIdentity) {
      if (
        existingIdentity.entryId !== entryId
        || existingIdentity.kind !== kind
        || existingIdentity.componentId !== componentId
      ) {
        throw new Error(`Candidate identity changed across versions: ${identityKey}`);
      }
      existingIdentity.occurrences.push({ catalogVersion, sourceLocator });
      return;
    }

    const existingEntryIdOwner = entryIdOwners.get(entryId);
    if (existingEntryIdOwner && existingEntryIdOwner !== identityKey) {
      throw new Error(
        `Candidate entryId collision ${entryId}: ${existingEntryIdOwner} and ${identityKey}`,
      );
    }
    entryIdOwners.set(entryId, identityKey);
    identities.set(identityKey, {
      entryId,
      kind,
      componentId,
      occurrences: [{ catalogVersion, sourceLocator }],
    });
  };

  for (const catalogVersion of CARD_MANIFEST_CATALOG_VERSIONS) {
    const source = readSource(catalogVersion);
    for (const entry of source.data.character_book.entries) {
      const sourceLocator = {
        sourceType: 'worldbook' as const,
        sourceId: entry.id,
        sourceName: entry.comment,
      };
      addOccurrence(catalogVersion, sourceLocator, classifyWorldBook(entry.comment));
    }
    for (const entry of source.data.extensions.regex_scripts) {
      const sourceLocator = {
        sourceType: 'regex' as const,
        sourceId: entry.id,
        sourceName: entry.scriptName,
      };
      addOccurrence(catalogVersion, sourceLocator, {
        kind: 'regex',
        componentId: classifyRegex(entry.scriptName),
      });
    }
  }

  return {
    schemaVersion: 1,
    reviewState: 'candidate',
    entries: [...identities.values()].map((identity) => {
      const bindingsByLocator = new Map<string, {
        catalogVersions: CardManifestCatalogVersion[];
        sourceLocator: SourceLocator;
      }>();
      for (const occurrence of identity.occurrences) {
        const key = locatorKey(occurrence.sourceLocator);
        const binding = bindingsByLocator.get(key);
        if (binding) {
          binding.catalogVersions.push(occurrence.catalogVersion);
        } else {
          bindingsByLocator.set(key, {
            catalogVersions: [occurrence.catalogVersion],
            sourceLocator: occurrence.sourceLocator,
          });
        }
      }
      return {
        entryId: identity.entryId,
        kind: identity.kind,
        componentId: identity.componentId,
        bindings: [...bindingsByLocator.values()],
      };
    }),
  };
}

function runCli(): void {
  const outputPath = process.argv[2];
  if (!outputPath) {
    throw new Error('Pass an explicit output path for the unreviewed candidate JSON');
  }
  if (fs.existsSync(outputPath)) {
    throw new Error(`Refusing to overwrite existing review material: ${outputPath}`);
  }
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(
    outputPath,
    `${JSON.stringify(generateBuiltinEntryRegistryCandidate(), null, 2)}\n`,
    'utf8',
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli();
}
