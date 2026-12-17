import {
  CARD_MANIFEST_CURRENT_SCHEMA_VERSION,
  CARD_MANIFEST_SCHEMA_VERSION,
  CARD_SOURCE_TYPES,
  DAOYUAN_CORE_ID,
  WORKSHOP_CHARACTER_POOL_COMPONENT_RANGE,
  cardComponentSchemaV1,
  cardEntryGroupSchemaV1,
  type CardComponentV1,
  type CardEntryGroup,
  type CardSourceType,
} from '@daoyuan/domain/card-manifest';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
} from '@daoyuan/domain/tavern/character-regex-contract';
import {
  getCardManifestCoreVersionLineage,
  getCardManifestRegistration,
  type CardComponentProfile,
  type CardManifestCoreVersion,
} from '@daoyuan/content/versioning/cards';

import {
  buildWorkshopCharacterPoolArtifacts,
  type CardManifestSourcePlan,
  type CardManifestSourcePlanV2,
  cardManifestSourcePlanSchema,
  cardManifestSourcePlanSchemaV2,
  cardSourceJsonSchema,
  readCardSourceScripts,
} from './source-builder';
import {
  getReviewedBuiltinEntriesForCoreVersion,
  type V1CardComponentId,
} from './builtin-entry-registry';

type CardComponentDefinition = Omit<CardComponentV1, 'memberEntryIds'>;

/**
 * The exact cores whose CardManifest shipped as v1, with components and
 * build-generated Workshop Regex. Their bytes and hashes are history:
 * Ledgers, plans and signed Indexes name them, so generation keeps
 * reproducing them exactly. Every core registered after them publishes a
 * single-core v2 manifest. Never add a version here.
 */
export const CARD_MANIFEST_V1_CORE_VERSIONS = Object.freeze([
  '4.9.0',
  '5.0.0',
  '5.1.0',
  '5.2.0',
  '5.3.0',
  '5.4.0',
  '5.4.2',
  '5.5.0',
  '5.5.1',
  '5.5.2',
  '5.5.3',
  '5.5.4',
  '5.5.5',
  '5.5.6',
  '5.5.7',
  '5.6.0',
  '5.7.0',
] as const satisfies readonly CardManifestCoreVersion[]);

const V1_CORE_VERSION_SET: ReadonlySet<string> = new Set(CARD_MANIFEST_V1_CORE_VERSIONS);

/** The CardManifest schema version an exact registered core publishes. */
export function cardManifestSchemaVersionOf(
  coreVersion: CardManifestCoreVersion,
): typeof CARD_MANIFEST_SCHEMA_VERSION | typeof CARD_MANIFEST_CURRENT_SCHEMA_VERSION {
  return V1_CORE_VERSION_SET.has(coreVersion)
    ? CARD_MANIFEST_SCHEMA_VERSION
    : CARD_MANIFEST_CURRENT_SCHEMA_VERSION;
}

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
    dependencies: { 'daoyuan.core': '>=4.9.0 <6.0.0' },
    conflicts: {},
  },
  'daoyuan.logic_review': {
    id: 'daoyuan.logic_review',
    displayName: '逻辑审查',
    description: '约束回复合理性、战斗审查与角色认知边界。',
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
  'daoyuan.mvu.floating_statusbar': {
    id: 'daoyuan.mvu.floating_statusbar',
    displayName: 'MVU 悬浮状态栏',
    description: '在酒馆父页面显示 MVU 悬浮状态栏。',
    required: false,
    dependencies: { 'daoyuan.worldbook.core.mvu': '>=5.4.0 <6.0.0' },
    conflicts: {},
  },
  'daoyuan.wiki': {
    id: 'daoyuan.wiki',
    displayName: '道渊 Wiki',
    description: '道渊词条查询 Widget。',
    required: false,
    dependencies: { 'daoyuan.core': '>=5.4.0 <6.0.0' },
    conflicts: {},
  },
  'daoyuan.workshop': {
    id: 'daoyuan.workshop',
    displayName: '道渊工坊',
    description: '角色卡内的道渊工坊入口与运行时。',
    required: false,
    dependencies: { 'daoyuan.core': '>=5.4.0 <6.0.0' },
    conflicts: {},
  },
  'daoyuan.phone': {
    id: 'daoyuan.phone',
    displayName: '道渊小手机',
    description: '道渊小手机界面与 MVU 数据交互。',
    required: false,
    dependencies: { 'daoyuan.worldbook.core.mvu': '>=5.4.0 <6.0.0' },
    conflicts: {},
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

const COMPONENT_IDS_BY_PROFILE = {
  base: BASE_COMPONENT_IDS,
  treasure: [...BASE_COMPONENT_IDS, 'daoyuan.聚宝乾坤'],
  expanded: [
    ...BASE_COMPONENT_IDS,
    'daoyuan.聚宝乾坤',
    'daoyuan.桃花灼灼',
    'daoyuan.encounter.xuantian',
    'daoyuan.encounter.immortal',
    WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.legacy,
    WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop,
  ],
} as const satisfies Record<CardComponentProfile, readonly V1CardComponentId[]>;

export class ReviewedBuiltinEntrySourceError extends Error {
  readonly code = 'INVALID_REVIEWED_BUILTIN_ENTRY_SOURCE' as const;

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ReviewedBuiltinEntrySourceError';
  }
}

function sourceLocatorKey(
  sourceType: CardSourceType,
  sourceId: number | string,
  sourceName: string,
): string {
  return `${sourceType}:${sourceId}:${sourceName}`;
}


function reviewedCardSource(coreVersion: CardManifestCoreVersion) {
  const registration = getCardManifestRegistration(coreVersion);
  if (!registration) {
    throw new ReviewedBuiltinEntrySourceError(`Unsupported CardManifest core version: ${coreVersion}`);
  }
  return {
    catalogVersion: registration.catalogVersion,
    formalName: registration.formalName,
    aliases: [...registration.aliases],
  };
}

/**
 * Expands reviewed identity facts into the v1 source plan consumed by the
 * strict builder. Source array position is consulted only to preserve
 * official ordering; it never participates in stable identity assignment.
 */
export function createReviewedCardManifestSourcePlan(
  sourceInput: unknown,
  coreVersion: CardManifestCoreVersion,
): CardManifestSourcePlan {
  return planReviewedCardSource(cardSourceJsonSchema.parse(sourceInput), coreVersion).plan;
}

/** The reviewed source-backed entries of one exact card, in source order. */
function reviewedSourceMappings(
  source: ReturnType<typeof cardSourceJsonSchema.parse>,
  coreVersion: CardManifestCoreVersion,
) {
  const sourcePositions = new Map<string, Readonly<{
    sourceIndex: number;
    sourceName: string;
    sourceType: CardSourceType;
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

  readCardSourceScripts(source).forEach((entry, sourceIndex) => {
    sourcePositions.set(sourceLocatorKey('script', entry.id, entry.name), {
      sourceIndex, sourceName: entry.name, sourceType: 'script',
    });
  });

  type ReviewedEntry = ReturnType<
    typeof getReviewedBuiltinEntriesForCoreVersion
  >[number];
  const mappingsBySourceLocator = new Map<string, Readonly<{
    entry: ReviewedEntry;
    position: Readonly<{
      sourceIndex: number;
      sourceName: string;
      sourceType: CardSourceType;
    }>;
  }>>();

  for (const lineageVersion of getCardManifestCoreVersionLineage(coreVersion)) {
    const requiresExactMatch = lineageVersion === coreVersion;
    for (const entry of getReviewedBuiltinEntriesForCoreVersion(lineageVersion)) {
      const locatorKey = sourceLocatorKey(
        entry.sourceLocator.sourceType,
        entry.sourceLocator.sourceId,
        entry.sourceLocator.sourceName,
      );
      const position = sourcePositions.get(locatorKey);
      if (!position) {
        if (requiresExactMatch) {
          throw new ReviewedBuiltinEntrySourceError(
            `Reviewed locator does not exactly match ${coreVersion}: ${entry.entryId}`,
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
        `${entry.entryId} resolves to more than one source locator in ${coreVersion}`,
      );
    }
    locatorByEntryId.set(entry.entryId, locatorKey);
  }

  const orderedMappings = [...mappingsBySourceLocator.values()].sort((left, right) => {
    if (left.position.sourceType !== right.position.sourceType) {
      return CARD_SOURCE_TYPES.indexOf(left.position.sourceType)
        - CARD_SOURCE_TYPES.indexOf(right.position.sourceType);
    }
    return left.position.sourceIndex - right.position.sourceIndex;
  });

  const registration = getCardManifestRegistration(coreVersion);
  if (!registration) {
    throw new ReviewedBuiltinEntrySourceError(`Unsupported CardManifest core version: ${coreVersion}`);
  }
  const hasScripts = orderedMappings.some(({ entry }) => entry.kind === 'script');
  // The reviewed groupings this card's profile offers, in definition order.
  const groupingIds: readonly V1CardComponentId[] = [
    ...COMPONENT_IDS_BY_PROFILE[registration.componentProfile],
    ...(hasScripts ? ['daoyuan.mvu.floating_statusbar', 'daoyuan.wiki', 'daoyuan.workshop', 'daoyuan.phone'] as const : []),
  ];
  const offeredGroupingIds = new Set<V1CardComponentId>(groupingIds);
  for (const { entry } of orderedMappings) {
    const unavailable = entry.entryGroupIds.find((groupId) => !offeredGroupingIds.has(groupId));
    if (unavailable !== undefined) {
      throw new ReviewedBuiltinEntrySourceError(
        `${entry.entryId} belongs to unavailable ${unavailable} in ${coreVersion}`,
      );
    }
  }

  const sourceBackedEntries = orderedMappings.map(({ entry }) => ({
    entryId: entry.entryId,
    kind: entry.kind,
    provenance: 'source-backed' as const,
    sourceLocator: entry.sourceLocator,
  }));
  const sourceRegexMappings = sourceBackedEntries
    .filter((entry): entry is Extract<
      CardManifestSourcePlan['entries'][number],
      { kind: 'regex'; provenance: 'source-backed' }
    > => entry.kind === 'regex');
  // Character-pool cards keep their legacy pools as card data in both
  // versions; only the v1 plan carries the generated Workshop Regex.
  const characterPoolArtifacts = (
    WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.coreVersions as readonly string[]
  ).includes(coreVersion)
    ? buildWorkshopCharacterPoolArtifacts(source, coreVersion, sourceRegexMappings)
    : null;
  return {
    groupingIds,
    orderedEntries: orderedMappings.map(({ entry }) => entry),
    sourceBackedEntries,
    characterPoolArtifacts,
  };
}

export function planReviewedCardSource(
  source: ReturnType<typeof cardSourceJsonSchema.parse>,
  coreVersion: CardManifestCoreVersion,
) {
  const {
    groupingIds: componentIds,
    orderedEntries,
    sourceBackedEntries,
    characterPoolArtifacts,
  } = reviewedSourceMappings(source, coreVersion);
  const membersByComponent = new Map<V1CardComponentId, string[]>(
    componentIds.map((componentId) => [componentId, []]),
  );
  for (const entry of orderedEntries) {
    membersByComponent.get(entry.componentId)?.push(entry.entryId);
  }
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

  const plan = cardManifestSourcePlanSchema.parse({
    coreVersion,
    source: reviewedCardSource(coreVersion),
    components,
    entries: [
      ...sourceBackedEntries,
      ...(characterPoolArtifacts?.generatedEntries ?? []),
    ],
  });
  return { plan, characterPoolArtifacts };
}

/**
 * The Entry Groups of a single-core manifest, from the same reviewed
 * definitions that named the v1 components: each group keeps that ID, name
 * and description and lists, in source order, every entry that names it.
 * An entry may be listed by several groups. A group without members is
 * omitted; the core is never a group, and the Workshop character-pool
 * injection has no members because the official DLC patches the source
 * Regex in place instead of adding generated ones.
 */
export function reviewedCardEntryGroups(
  groupIds: readonly V1CardComponentId[],
  entries: readonly Readonly<{ entryId: string; entryGroupIds: readonly V1CardComponentId[] }>[],
): readonly CardEntryGroup[] {
  return groupIds.flatMap((groupId) => {
    if (groupId === DAOYUAN_CORE_ID) return [];
    const memberEntryIds = entries
      .filter(({ entryGroupIds }) => entryGroupIds.includes(groupId))
      .map(({ entryId }) => entryId);
    if (memberEntryIds.length === 0) return [];
    const { id, displayName, description } = COMPONENT_DEFINITIONS[groupId];
    return [cardEntryGroupSchemaV1.parse({ id, displayName, description, memberEntryIds })];
  });
}

/** Expands reviewed identity facts into the single-core v2 source plan. */
export function planReviewedCardSourceV2(
  source: ReturnType<typeof cardSourceJsonSchema.parse>,
  coreVersion: CardManifestCoreVersion,
): Readonly<{
  plan: CardManifestSourcePlanV2;
  characterPoolArtifacts: ReturnType<typeof reviewedSourceMappings>['characterPoolArtifacts'];
}> {
  const {
    groupingIds,
    orderedEntries,
    sourceBackedEntries,
    characterPoolArtifacts,
  } = reviewedSourceMappings(source, coreVersion);
  const plan = cardManifestSourcePlanSchemaV2.parse({
    coreVersion,
    source: reviewedCardSource(coreVersion),
    entryGroups: reviewedCardEntryGroups(groupingIds, orderedEntries),
    entries: sourceBackedEntries,
  });
  return { plan, characterPoolArtifacts };
}
