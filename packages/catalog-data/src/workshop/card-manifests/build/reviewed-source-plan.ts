import {
  getCatalogVersionRegistration,
} from '@daoyuan/catalog/versioning';
import {
  CARD_MANIFEST_CATALOG_VERSIONS,
  WORKSHOP_CHARACTER_POOL_COMPONENT_RANGE,
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  cardComponentSchemaV1,
  getCardManifestCatalogVersionLineage,
  type CardManifestCatalogVersion,
  type CardComponentV1,
} from '@daoyuan/catalog-data/workshop-card-manifests';

import {
  buildWorkshopCharacterPoolArtifacts,
  type CardManifestSourcePlan,
  cardManifestSourcePlanSchema,
  cardSourceJsonSchema,
} from './source-builder';
import {
  getReviewedBuiltinEntriesForCatalogVersion,
  type V1CardComponentId,
} from './builtin-entry-registry';

type CardComponentDefinition = Omit<CardComponentV1, 'memberEntryIds'>;

const COMPONENT_DEFINITIONS = {
  'daoyuan.core': {
    id: 'daoyuan.core',
    displayName: '道渊核心',
    description: '角色卡版本与依赖图的必选根节点。',
    required: true,
    dependencies: {},
    conflicts: {},
  },
  'daoyuan.worldbook.core': {
    id: 'daoyuan.worldbook.core',
    displayName: '基础世界书',
    description: '未划入专项组件的内建 Worldbook 条目。',
    required: false,
    dependencies: { 'daoyuan.core': '>=4.9.0 <6.0.0' },
    conflicts: {},
  },
  'daoyuan.worldbook.core.mvu': {
    id: 'daoyuan.worldbook.core.mvu',
    displayName: 'MVU 数据协议',
    description: 'MVU 变量、初始化与更新协议 Worldbook 与 Regex 条目。',
    required: false,
    dependencies: { 'daoyuan.core': '>=4.9.0 <6.0.0' },
    conflicts: {},
  },
  'daoyuan.logic_review': {
    id: 'daoyuan.logic_review',
    displayName: '逻辑审查',
    description: '约束回复合理性并隐藏内部思考内容。',
    required: false,
    dependencies: { 'daoyuan.core': '>=4.9.0 <6.0.0' },
    conflicts: {},
  },
  'daoyuan.realm.xuantian': {
    id: 'daoyuan.realm.xuantian',
    displayName: '玄天界',
    description: '玄天界内容开关及其完整引用目标。',
    required: false,
    dependencies: { 'daoyuan.core': '>=4.9.0 <6.0.0' },
    conflicts: {},
  },
  'daoyuan.realm.immortal': {
    id: 'daoyuan.realm.immortal',
    displayName: '仙界',
    description: '仙界内容开关及其完整引用目标。',
    required: false,
    dependencies: { 'daoyuan.core': '>=4.9.0 <6.0.0' },
    conflicts: {},
  },
  'daoyuan.encounter.xuantian': {
    id: 'daoyuan.encounter.xuantian',
    displayName: '玄天界动态相遇',
    description: '玄天界动态人物相遇规则。',
    required: false,
    dependencies: {
      'daoyuan.realm.xuantian': '>=5.2.0 <6.0.0',
      'daoyuan.worldbook.core.mvu': '>=5.2.0 <6.0.0',
    },
    conflicts: {},
  },
  'daoyuan.encounter.immortal': {
    id: 'daoyuan.encounter.immortal',
    displayName: '仙界动态相遇',
    description: '仙界动态人物相遇规则。',
    required: false,
    dependencies: {
      'daoyuan.realm.immortal': '>=5.2.0 <6.0.0',
      'daoyuan.worldbook.core.mvu': '>=5.2.0 <6.0.0',
    },
    conflicts: {},
  },
  'daoyuan.character_creator': {
    id: 'daoyuan.character_creator',
    displayName: '开局人物创建',
    description: '开局创建人物并初始化 MVU 数据。',
    required: false,
    dependencies: { 'daoyuan.worldbook.core.mvu': '>=4.9.0 <6.0.0' },
    conflicts: {},
  },
  'daoyuan.regex.core': {
    id: 'daoyuan.regex.core',
    displayName: '基础正则',
    description: '除 MVU 状态栏以外的内建 Regex 条目。',
    required: false,
    dependencies: { 'daoyuan.core': '>=4.9.0 <6.0.0' },
    conflicts: {},
  },
  'daoyuan.regex.core.mvu.statusbar': {
    id: 'daoyuan.regex.core.mvu.statusbar',
    displayName: 'MVU 状态栏',
    description: '读取 MVU 数据并渲染交互状态栏。',
    required: false,
    dependencies: { 'daoyuan.worldbook.core.mvu': '>=4.9.0 <6.0.0' },
    conflicts: {},
  },
  [WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.legacy]: {
    id: WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.legacy,
    displayName: '原版角色池注入',
    description: '使用角色卡内建的八组静态随机人物名单。',
    required: false,
    dependencies: { 'daoyuan.core': WORKSHOP_CHARACTER_POOL_COMPONENT_RANGE },
    conflicts: {
      [WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop]:
        WORKSHOP_CHARACTER_POOL_COMPONENT_RANGE,
    },
  },
  [WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop]: {
    id: WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop,
    displayName: 'Workshop 角色池注入',
    description: '让八组随机人物注入读取 Workshop 已安装且启用的角色。',
    required: false,
    dependencies: { 'daoyuan.core': WORKSHOP_CHARACTER_POOL_COMPONENT_RANGE },
    conflicts: {
      [WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.legacy]:
        WORKSHOP_CHARACTER_POOL_COMPONENT_RANGE,
    },
  },
  'daoyuan.聚宝乾坤': {
    id: 'daoyuan.聚宝乾坤',
    displayName: '聚宝乾坤',
    description: '万宝楼、黑金阁及其明确归属角色。',
    required: false,
    dependencies: { 'daoyuan.core': '>=5.0.0 <6.0.0' },
    conflicts: {},
  },
  'daoyuan.桃花灼灼': {
    id: 'daoyuan.桃花灼灼',
    displayName: '桃花灼灼',
    description: '桃花宗及其明确归属角色。',
    required: false,
    dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
    conflicts: {},
  },
} as const satisfies Record<V1CardComponentId, CardComponentDefinition>;

const BASE_COMPONENT_IDS = [
  'daoyuan.core',
  'daoyuan.worldbook.core',
  'daoyuan.worldbook.core.mvu',
  'daoyuan.logic_review',
  'daoyuan.realm.xuantian',
  'daoyuan.realm.immortal',
  'daoyuan.character_creator',
  'daoyuan.regex.core',
  'daoyuan.regex.core.mvu.statusbar',
] as const satisfies readonly V1CardComponentId[];

const COMPONENT_IDS_INTRODUCED_BY_CATALOG_VERSION:
Partial<Record<CardManifestCatalogVersion, readonly V1CardComponentId[]>> = {
  v50: ['daoyuan.聚宝乾坤'],
  v52: [
    'daoyuan.桃花灼灼',
    'daoyuan.encounter.xuantian',
    'daoyuan.encounter.immortal',
    WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.legacy,
    WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop,
  ],
};

const REVIEWED_SOURCE_FORMAL_NAME_OVERRIDES:
Partial<Record<CardManifestCatalogVersion, string>> = {
  v49: '《道渊》4.9版本',
};

const REVIEWED_SOURCE_ALIASES:
Partial<Record<CardManifestCatalogVersion, readonly string[]>> = {
  v53: ['《道渊》v5.31'],
};

export class ReviewedBuiltinEntrySourceError extends Error {
  readonly code = 'INVALID_REVIEWED_BUILTIN_ENTRY_SOURCE' as const;

  constructor(message: string) {
    super(message);
    this.name = 'ReviewedBuiltinEntrySourceError';
  }
}

function sourceLocatorKey(
  sourceType: 'worldbook' | 'regex',
  sourceId: number | string,
  sourceName: string,
): string {
  return `${sourceType}:${sourceId}:${sourceName}`;
}

function componentIdsForCatalogVersion(
  catalogVersion: CardManifestCatalogVersion,
): readonly V1CardComponentId[] {
  const versionIndex = CARD_MANIFEST_CATALOG_VERSIONS.indexOf(catalogVersion);
  if (versionIndex < 0) {
    throw new ReviewedBuiltinEntrySourceError(
      `Unsupported CardManifest Catalog version: ${catalogVersion}`,
    );
  }
  return [
    ...BASE_COMPONENT_IDS,
    ...CARD_MANIFEST_CATALOG_VERSIONS
      .slice(0, versionIndex + 1)
      .flatMap((version) => COMPONENT_IDS_INTRODUCED_BY_CATALOG_VERSION[version] ?? []),
  ];
}

function reviewedCardSource(catalogVersion: CardManifestCatalogVersion) {
  const registration = getCatalogVersionRegistration(catalogVersion);
  return {
    catalogVersion,
    formalName: REVIEWED_SOURCE_FORMAL_NAME_OVERRIDES[catalogVersion]
      ?? `《道渊》v${registration.label}`,
    aliases: [...(REVIEWED_SOURCE_ALIASES[catalogVersion] ?? [])],
  };
}

/**
 * Expands reviewed identity facts into the source plan consumed by the strict
 * builder. Source array position is consulted only to preserve official
 * ordering; it never participates in stable identity assignment.
 */
export function createReviewedCardManifestSourcePlan(
  sourceInput: unknown,
  catalogVersion: CardManifestCatalogVersion,
): CardManifestSourcePlan {
  const source = cardSourceJsonSchema.parse(sourceInput);
  const sourcePositions = new Map<string, Readonly<{
    sourceIndex: number;
    sourceName: string;
    sourceType: 'worldbook' | 'regex';
  }>>();

  source.data.character_book.entries.forEach((entry, sourceIndex) => {
    sourcePositions.set(sourceLocatorKey('worldbook', entry.id, entry.comment), {
      sourceIndex,
      sourceName: entry.comment,
      sourceType: 'worldbook',
    });
  });
  source.data.extensions.regex_scripts.forEach((entry, sourceIndex) => {
    sourcePositions.set(sourceLocatorKey('regex', entry.id, entry.scriptName), {
      sourceIndex,
      sourceName: entry.scriptName,
      sourceType: 'regex',
    });
  });

  type ReviewedEntry = ReturnType<
    typeof getReviewedBuiltinEntriesForCatalogVersion
  >[number];
  const mappingsBySourceLocator = new Map<string, Readonly<{
    entry: ReviewedEntry;
    position: Readonly<{
      sourceIndex: number;
      sourceName: string;
      sourceType: 'worldbook' | 'regex';
    }>;
  }>>();

  for (const lineageVersion of getCardManifestCatalogVersionLineage(catalogVersion)) {
    const requiresExactMatch = lineageVersion === catalogVersion;
    for (const entry of getReviewedBuiltinEntriesForCatalogVersion(lineageVersion)) {
      const locatorKey = sourceLocatorKey(
        entry.sourceLocator.sourceType,
        entry.sourceLocator.sourceId,
        entry.sourceLocator.sourceName,
      );
      const position = sourcePositions.get(locatorKey);
      if (!position) {
        if (requiresExactMatch) {
          throw new ReviewedBuiltinEntrySourceError(
            `Reviewed locator does not exactly match ${catalogVersion}: ${entry.entryId}`,
          );
        }
        continue;
      }
      if (!mappingsBySourceLocator.has(locatorKey)) {
        mappingsBySourceLocator.set(locatorKey, { entry, position });
      }
    }
  }

  const locatorByEntryId = new Map<string, string>();
  for (const [locatorKey, { entry }] of mappingsBySourceLocator) {
    const existingLocator = locatorByEntryId.get(entry.entryId);
    if (existingLocator && existingLocator !== locatorKey) {
      throw new ReviewedBuiltinEntrySourceError(
        `${entry.entryId} resolves to more than one source locator in ${catalogVersion}`,
      );
    }
    locatorByEntryId.set(entry.entryId, locatorKey);
  }

  const orderedMappings = [...mappingsBySourceLocator.values()].sort((left, right) => {
    if (left.position.sourceType !== right.position.sourceType) {
      return left.position.sourceType === 'worldbook' ? -1 : 1;
    }
    return left.position.sourceIndex - right.position.sourceIndex;
  });

  const componentIds = componentIdsForCatalogVersion(catalogVersion);
  const activeComponentIds = new Set<V1CardComponentId>(componentIds);
  const membersByComponent = new Map<V1CardComponentId, string[]>(
    componentIds.map((componentId) => [componentId, []]),
  );

  for (const { entry } of orderedMappings) {
    if (!activeComponentIds.has(entry.componentId)) {
      throw new ReviewedBuiltinEntrySourceError(
        `${entry.entryId} belongs to unavailable ${entry.componentId} in ${catalogVersion}`,
      );
    }
    membersByComponent.get(entry.componentId)?.push(entry.entryId);
  }

  const coreVersion = getCatalogVersionRegistration(catalogVersion).coreVersion;
  const sourceRegexMappings = orderedMappings
    .map(({ entry }) => ({
      entryId: entry.entryId,
      kind: entry.kind,
      provenance: 'source-backed' as const,
      sourceLocator: entry.sourceLocator,
    }))
    .filter((entry): entry is Extract<
      CardManifestSourcePlan['entries'][number],
      { kind: 'regex'; provenance: 'source-backed' }
    > => entry.kind === 'regex');
  const characterPoolArtifacts = catalogVersion === 'v52' || catalogVersion === 'v53' || catalogVersion === 'v54'
    ? buildWorkshopCharacterPoolArtifacts(source, coreVersion, sourceRegexMappings)
    : null;
  if (characterPoolArtifacts) {
    membersByComponent.set(
      WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop,
      WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.map(
        ({ generatedEntryId }) => generatedEntryId,
      ),
    );
  }

  const components = componentIds.map((componentId) => cardComponentSchemaV1.parse({
    ...COMPONENT_DEFINITIONS[componentId],
    memberEntryIds: membersByComponent.get(componentId) ?? [],
  }));

  return cardManifestSourcePlanSchema.parse({
    coreVersion,
    source: reviewedCardSource(catalogVersion),
    components,
    entries: [
      ...orderedMappings.map(({ entry }) => ({
        entryId: entry.entryId,
        kind: entry.kind,
        provenance: 'source-backed' as const,
        sourceLocator: entry.sourceLocator,
      })),
      ...(characterPoolArtifacts?.generatedEntries ?? []),
    ],
  });
}
