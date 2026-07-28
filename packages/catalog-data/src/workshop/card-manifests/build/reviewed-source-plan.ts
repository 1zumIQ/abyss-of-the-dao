import {
  getCatalogVersionRegistration,
  type PublishedVersionKey,
} from '@daoyuan/catalog/versioning';
import {
  cardComponentSchemaV1,
  type CardComponentV1,
} from '@daoyuan/catalog-data/workshop-card-manifests';

import {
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
    description: 'MVU 变量、初始化与更新协议 Worldbook 条目。',
    required: false,
    dependencies: { 'daoyuan.worldbook.core': '>=4.9.0 <6.0.0' },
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
  'daoyuan.聚宝乾坤': {
    id: 'daoyuan.聚宝乾坤',
    displayName: '聚宝乾坤',
    description: '万宝楼、黑金阁及其明确归属角色。',
    required: false,
    dependencies: { 'daoyuan.worldbook.core': '>=5.0.0 <6.0.0' },
    conflicts: {},
  },
  'daoyuan.桃花灼灼': {
    id: 'daoyuan.桃花灼灼',
    displayName: '桃花灼灼',
    description: '桃花宗及其明确归属角色。',
    required: false,
    dependencies: { 'daoyuan.worldbook.core': '>=5.2.0 <6.0.0' },
    conflicts: {},
  },
} as const satisfies Record<V1CardComponentId, CardComponentDefinition>;

const COMPONENT_IDS_BY_CATALOG_VERSION = {
  v49: [
    'daoyuan.core',
    'daoyuan.worldbook.core',
    'daoyuan.worldbook.core.mvu',
    'daoyuan.regex.core',
    'daoyuan.regex.core.mvu.statusbar',
  ],
  v50: [
    'daoyuan.core',
    'daoyuan.worldbook.core',
    'daoyuan.worldbook.core.mvu',
    'daoyuan.regex.core',
    'daoyuan.regex.core.mvu.statusbar',
    'daoyuan.聚宝乾坤',
  ],
  v51: [
    'daoyuan.core',
    'daoyuan.worldbook.core',
    'daoyuan.worldbook.core.mvu',
    'daoyuan.regex.core',
    'daoyuan.regex.core.mvu.statusbar',
    'daoyuan.聚宝乾坤',
  ],
  v52: [
    'daoyuan.core',
    'daoyuan.worldbook.core',
    'daoyuan.worldbook.core.mvu',
    'daoyuan.regex.core',
    'daoyuan.regex.core.mvu.statusbar',
    'daoyuan.聚宝乾坤',
    'daoyuan.桃花灼灼',
  ],
} as const satisfies Record<PublishedVersionKey, readonly V1CardComponentId[]>;

const REVIEWED_CARD_SOURCE_BY_CATALOG_VERSION = {
  v49: { catalogVersion: 'v49', formalName: '《道渊》4.9版本', aliases: [] },
  v50: { catalogVersion: 'v50', formalName: '《道渊》v5.0', aliases: [] },
  v51: { catalogVersion: 'v51', formalName: '《道渊》v5.1', aliases: [] },
  v52: { catalogVersion: 'v52', formalName: '《道渊》v5.2', aliases: [] },
} as const satisfies Record<PublishedVersionKey, Readonly<{
  catalogVersion: PublishedVersionKey;
  formalName: string;
  aliases: readonly string[];
}>>;

export class ReviewedBuiltinEntrySourceError extends Error {
  readonly code = 'INVALID_REVIEWED_BUILTIN_ENTRY_SOURCE' as const;

  constructor(message: string) {
    super(message);
    this.name = 'ReviewedBuiltinEntrySourceError';
  }
}

function sourceKey(sourceType: 'worldbook' | 'regex', sourceId: number | string): string {
  return `${sourceType}:${sourceId}`;
}

/**
 * Expands reviewed identity facts into the source plan consumed by the strict
 * builder. Source array position is consulted only to preserve official
 * ordering; it never participates in stable identity assignment.
 */
export function createReviewedCardManifestSourcePlan(
  sourceInput: unknown,
  catalogVersion: PublishedVersionKey,
): CardManifestSourcePlan {
  const source = cardSourceJsonSchema.parse(sourceInput);
  const reviewedEntries = getReviewedBuiltinEntriesForCatalogVersion(catalogVersion);
  const sourcePositions = new Map<string, Readonly<{
    sourceIndex: number;
    sourceName: string;
    sourceType: 'worldbook' | 'regex';
  }>>();

  source.data.character_book.entries.forEach((entry, sourceIndex) => {
    sourcePositions.set(sourceKey('worldbook', entry.id), {
      sourceIndex,
      sourceName: entry.comment,
      sourceType: 'worldbook',
    });
  });
  source.data.extensions.regex_scripts.forEach((entry, sourceIndex) => {
    sourcePositions.set(sourceKey('regex', entry.id), {
      sourceIndex,
      sourceName: entry.scriptName,
      sourceType: 'regex',
    });
  });

  const orderedMappings = reviewedEntries.map((entry) => {
    const position = sourcePositions.get(sourceKey(
      entry.sourceLocator.sourceType,
      entry.sourceLocator.sourceId,
    ));
    if (!position || position.sourceName !== entry.sourceLocator.sourceName) {
      throw new ReviewedBuiltinEntrySourceError(
        `Reviewed locator does not exactly match ${catalogVersion}: ${entry.entryId}`,
      );
    }
    return { entry, position };
  }).sort((left, right) => {
    if (left.position.sourceType !== right.position.sourceType) {
      return left.position.sourceType === 'worldbook' ? -1 : 1;
    }
    return left.position.sourceIndex - right.position.sourceIndex;
  });

  const componentIds = COMPONENT_IDS_BY_CATALOG_VERSION[catalogVersion];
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

  const components = componentIds.map((componentId) => cardComponentSchemaV1.parse({
    ...COMPONENT_DEFINITIONS[componentId],
    memberEntryIds: membersByComponent.get(componentId) ?? [],
  }));

  return cardManifestSourcePlanSchema.parse({
    coreVersion: getCatalogVersionRegistration(catalogVersion).coreVersion,
    source: REVIEWED_CARD_SOURCE_BY_CATALOG_VERSION[catalogVersion],
    components,
    entries: orderedMappings.map(({ entry }) => ({
      entryId: entry.entryId,
      kind: entry.kind,
      sourceLocator: entry.sourceLocator,
    })),
  });
}
