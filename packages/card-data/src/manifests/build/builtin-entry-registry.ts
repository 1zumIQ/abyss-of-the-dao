import { wellFormedUnicodeTextSchema } from '@daoyuan/schema/text';
import { z } from 'zod';

import reviewedRegistryJson from './builtin-entry-registry.json';
import {
  builtinEntryIdSchema,
  cardComponentIdSchema,
  type CardSourceType,
} from '@daoyuan/domain/card-manifest';
import {
  CARD_MANIFEST_CORE_VERSIONS,
} from '@daoyuan/content/versioning/cards';

const V1_CARD_COMPONENT_IDS = [
  'daoyuan.core',
  'daoyuan.worldbook.core',
  'daoyuan.worldbook.core.mvu',
  'daoyuan.logic_review',
  'daoyuan.realm.xuantian',
  'daoyuan.realm.immortal',
  'daoyuan.encounter.xuantian',
  'daoyuan.encounter.immortal',
  'daoyuan.character_creator',
  'daoyuan.regex.core',
  'daoyuan.regex.core.mvu.statusbar',
  'daoyuan.regex.legacy_character_injection',
  'daoyuan.regex.workshop_character_injection',
  'daoyuan.聚宝乾坤',
  'daoyuan.桃花灼灼',
  'daoyuan.mvu.floating_statusbar',
  'daoyuan.wiki',
  'daoyuan.workshop',
  'daoyuan.phone',
] as const;

const coreVersionSchema = z.enum(CARD_MANIFEST_CORE_VERSIONS);
const v1CardComponentIdSchema = z.enum(V1_CARD_COMPONENT_IDS)
  .refine((value) => cardComponentIdSchema.safeParse(value).success);
const sourceNameSchema = wellFormedUnicodeTextSchema
  .min(1)
  .refine((value) => value.normalize('NFC') === value, {
    message: 'Source name must use NFC normalization',
  })
  .refine((value) => !value.includes('\r'), {
    message: 'Source name must use LF line endings',
  });

const worldbookSourceLocatorSchema = z.strictObject({
  sourceType: z.literal('worldbook'),
  sourceId: z.number().int().nonnegative(),
  sourceName: sourceNameSchema,
});

const regexSourceLocatorSchema = z.strictObject({
  sourceType: z.literal('regex'),
  sourceId: z.uuidv4().refine((value) => value === value.toLowerCase()),
  sourceName: sourceNameSchema,
});

const versionedWorldbookBindingSchema = z.strictObject({
  coreVersions: z.array(coreVersionSchema).min(1),
  sourceLocator: worldbookSourceLocatorSchema,
});

const versionedRegexBindingSchema = z.strictObject({
  coreVersions: z.array(coreVersionSchema).min(1),
  sourceLocator: regexSourceLocatorSchema,
});

const scriptSourceLocatorSchema = regexSourceLocatorSchema.extend({ sourceType: z.literal('script') });
const versionedScriptBindingSchema = z.strictObject({
  coreVersions: z.array(coreVersionSchema).min(1),
  sourceLocator: scriptSourceLocatorSchema,
});

/**
 * `componentId` names the v1 component that owned the entry in a shipped v1
 * manifest and the first Entry Group that lists it in a single-core manifest.
 * `additionalEntryGroupIds` lists the further Entry Groups of a single-core
 * manifest that show the same entry; a v1 component never shares an entry.
 */
const registryEntryGroupingShape = {
  componentId: v1CardComponentIdSchema,
  additionalEntryGroupIds: z.array(v1CardComponentIdSchema).min(1).optional(),
};

const registryEntrySchema = z.discriminatedUnion('kind', [
  z.strictObject({
    entryId: builtinEntryIdSchema,
    kind: z.literal('worldbook'),
    ...registryEntryGroupingShape,
    bindings: z.array(versionedWorldbookBindingSchema).min(1),
  }),
  z.strictObject({
    entryId: builtinEntryIdSchema,
    kind: z.literal('character'),
    ...registryEntryGroupingShape,
    bindings: z.array(versionedWorldbookBindingSchema).min(1),
  }),
  z.strictObject({
    entryId: builtinEntryIdSchema,
    kind: z.literal('script'),
    ...registryEntryGroupingShape,
    bindings: z.array(versionedScriptBindingSchema).min(1),
  }),
  z.strictObject({
    entryId: builtinEntryIdSchema,
    kind: z.literal('regex'),
    ...registryEntryGroupingShape,
    bindings: z.array(versionedRegexBindingSchema).min(1),
  }),
]);

const APPROVED_MULTI_LOCATOR_ENTRY_IDS = new Set<string>([
  'daoyuan.script.phone',
  // v5.7 expands the title of the existing MVU update rules.
  'daoyuan.worldbook.mvu_update',
  // v5.6 restores the tribulation realm and splits difficulty into two tiers.
  'daoyuan.worldbook.渡劫期',
  'daoyuan.worldbook.困难模式',
  // v5.5.5 retains the battle judgment identity after its Regex UUID rotates.
  'daoyuan.regex.天道战斗判定',
  // v5.5 plot-only prefixes and the corrected character name retain identity.
  'daoyuan.worldbook.合理性审查',
  'daoyuan.worldbook.回忆',
  'daoyuan.worldbook.玄天界动态人物相遇',
  'daoyuan.worldbook.仙界动态人物相遇',
  'daoyuan.worldbook.天道战斗审查',
  'daoyuan.worldbook.详细人物设定_商心慈',
  'daoyuan.regex.mvu_statusbar',
  'daoyuan.regex.开局创造人物2',
  // v5.4 reviewed source-name normalization and Regex UUID rotations.
  'daoyuan.worldbook.详细人物_林若悠',
  'daoyuan.worldbook.详细人物_宫银叶',
  'daoyuan.worldbook.详细人物_慕欣心',
  'daoyuan.worldbook.地点详情_中央神州',
  'daoyuan.worldbook.妖族势力_孔灵月',
  'daoyuan.worldbook.苏千媚',
  'daoyuan.worldbook.地点详情_南离火洲',
  'daoyuan.worldbook.地点详情_北冥雪原',
  'daoyuan.worldbook.人物详情_苏灿灿',
  'daoyuan.worldbook.人物详情_苏辰',
  'daoyuan.worldbook.详情人物_慕清弦',
  'daoyuan.worldbook.详情人物_温月清',
  'daoyuan.worldbook.详情人物_温小暖',
  'daoyuan.worldbook.详细人物_韩立',
  'daoyuan.worldbook.详细人物_南宫婉',
  'daoyuan.worldbook.详细人物_银月',
  'daoyuan.worldbook.详细物品_小绿瓶',
  'daoyuan.worldbook.详细物品_青竹蜂云剑',
  'daoyuan.worldbook.详细_噬金虫群设定',
  'daoyuan.worldbook.详细物品_风雷翅',
  'daoyuan.worldbook.详细灵宠_啼魂兽',
  'daoyuan.worldbook.详细物品_虚天鼎',
  'daoyuan.worldbook.详细物品_辟邪神雷',
  'daoyuan.worldbook.详细人物_石昊',
  'daoyuan.worldbook.详细人物_白小纯',
  'daoyuan.worldbook.详细人物_候小妹',
  'daoyuan.worldbook.详细人物_古月方源',
  'daoyuan.worldbook.详细人物_宋文',
  'daoyuan.worldbook.详细_血海地印',
  'daoyuan.worldbook.详细_尸王转生决',
  'daoyuan.worldbook.详细_九大天雷秘术',
  'daoyuan.worldbook.详细_万毒混元身',
  'daoyuan.worldbook.详细_疑神刺',
  'daoyuan.worldbook.详细_血遁术',
  'daoyuan.worldbook.详细_替死傀儡术',
  'daoyuan.worldbook.详细_噬元噬魂诀',
  'daoyuan.worldbook.详细_血祭术',
  'daoyuan.worldbook.详细_幽冥爪',
  'daoyuan.worldbook.详细人物_嫣雨烟',
  'daoyuan.worldbook.详细人物_唐弎',
  'daoyuan.worldbook.详细人物_银黎',
  'daoyuan.worldbook.详细人物_红蝶',
  'daoyuan.worldbook.详细人物_王林',
  'daoyuan.worldbook.详细人物_楚星绾',
  'daoyuan.worldbook.详细人物_上官玥',
  'daoyuan.worldbook.地点详情_幽林血沼',
  'daoyuan.worldbook.地点详情_庚金剑冢',
  'daoyuan.worldbook.地点详情_琉璃净月宫',
  'daoyuan.worldbook.地点详情_五行碎层',
  'daoyuan.worldbook.地点详情_无垠沙海镜像',
  'daoyuan.worldbook.地点详情_陨圣乱墟',
  'daoyuan.worldbook.地点详情_黄泉冥河引',
  'daoyuan.worldbook.地点详情_天渊起源地',
  'daoyuan.worldbook.详细人物_秦浅月',
  'daoyuan.worldbook.详细势力_万法宗',
  'daoyuan.worldbook.详细人物_许千寻',
  'daoyuan.worldbook.详细人物_玄清',
  'daoyuan.worldbook.详细人物_柳依依',
  'daoyuan.worldbook.详细人物_顾长枫',
  'daoyuan.worldbook.详细人物_萧玉寒',
  'daoyuan.worldbook.详细人物_苏清禾',
  'daoyuan.worldbook.详细人物_云糯糯',
  'daoyuan.worldbook.详细人物_苏绾影',
  'daoyuan.worldbook.详细人物_凌阮阮',
  'daoyuan.worldbook.详细人物_叶倾心',
  'daoyuan.worldbook.详细人物_汐怡',
  'daoyuan.worldbook.详细人物_桃夭夭',
  'daoyuan.worldbook.详细人物_顾幽梵',
  'daoyuan.worldbook.详细人物_苏珞刹',
  'daoyuan.worldbook.详细人物_霖仙怡',
  'daoyuan.worldbook.详细人物_冥霜儿',
  'daoyuan.worldbook.详细人物_楚玉璃',
  'daoyuan.worldbook.详细人物_白玖璃',
  'daoyuan.worldbook.详细人物_青木璇',
  'daoyuan.worldbook.详细人物_璃杏',
  'daoyuan.worldbook.详细人物_杜月菲',
  'daoyuan.worldbook.详细人物_慕容无尘',
  'daoyuan.worldbook.详细人物_慕容初袖',
  'daoyuan.worldbook.详细人物_慕容落羽',
  'daoyuan.worldbook.详细人物_萌梦',
  'daoyuan.worldbook.详细人物_钰仙儿',
  'daoyuan.worldbook.详细人物_青渝',
  'daoyuan.worldbook.详细人物_齐天麟',
  'daoyuan.worldbook.详细人物_风梧音',
  'daoyuan.worldbook.详细人物_秦汐雅',
  'daoyuan.worldbook.详细人物_凌天辰',
  'daoyuan.worldbook.详细人物_凌紫嫣',
  'daoyuan.worldbook.详细人物_叶婷',
  'daoyuan.worldbook.详细人物_舞弦琴',
  'daoyuan.worldbook.详细人物_星宿',
  'daoyuan.worldbook.详细人物_红莲',
  'daoyuan.worldbook.详细人物_南可熙',
  'daoyuan.worldbook.详细人物_凤灵儿',
  'daoyuan.worldbook.详细人物_公孙清',
  'daoyuan.worldbook.势力详细_星道宗',
  'daoyuan.worldbook.地点详情_西漠佛国',
  'daoyuan.worldbook.势力详情_湮丹宗',
  'daoyuan.worldbook.势力详情_灵墟宗',
  'daoyuan.worldbook.势力详情_青玉宗',
  'daoyuan.worldbook.势力详情_符韵门',
  'daoyuan.worldbook.势力详情_阵天宗',
  'daoyuan.worldbook.长孙镜华',
  'daoyuan.worldbook.势力详情_万宝楼',
  'daoyuan.worldbook.势力详情_黑金阁',
  'daoyuan.character.金玉满',
  'daoyuan.character.小翠',
  'daoyuan.character.万金柝',
  'daoyuan.character.万璇玑',
  'daoyuan.worldbook.人物详情_叶焚渊',
  'daoyuan.worldbook.人物详情_显宝',
  'daoyuan.worldbook.人物详情_海伊',
  'daoyuan.worldbook.人物详情_柳舞蝶',
  'daoyuan.regex.不输出思考',
  'daoyuan.regex.吃鱼_mvu状态栏_v1_9_5',
]);

function locatorIdentityKey(locator: Readonly<{
  sourceType: CardSourceType;
  sourceId: number | string;
  sourceName: string;
}>): string {
  return `${locator.sourceType}:${locator.sourceId}:${locator.sourceName}`;
}

export const builtinEntryRegistrySchema = z.strictObject({
  reviewState: z.literal('reviewed'),
  entries: z.array(registryEntrySchema).min(1),
}).superRefine((registry, context) => {
  const entryIds = new Set<string>();
  const locatorOwners = new Map<string, string>();
  const versionSourceOwners = new Map<string, string>();

  registry.entries.forEach((entry, entryIndex) => {
    if (entryIds.has(entry.entryId)) {
      context.addIssue({
        code: 'custom',
        path: ['entries', entryIndex, 'entryId'],
        message: `Duplicate built-in entryId: ${entry.entryId}`,
      });
    }
    entryIds.add(entry.entryId);

    const expectedEntryIdPrefix = `daoyuan.${entry.kind}.`;
    if (!entry.entryId.startsWith(expectedEntryIdPrefix)) {
      context.addIssue({
        code: 'custom',
        path: ['entries', entryIndex, 'entryId'],
        message: `${entry.kind} entryId must start with ${expectedEntryIdPrefix}`,
      });
    }

    if (entry.componentId === 'daoyuan.core') {
      context.addIssue({
        code: 'custom',
        path: ['entries', entryIndex, 'componentId'],
        message: 'daoyuan.core does not own Worldbook or Regex entries',
      });
    }
    const groupIds = new Set<string>([entry.componentId]);
    entry.additionalEntryGroupIds?.forEach((groupId, groupIndex) => {
      if (groupIds.has(groupId) || groupId === 'daoyuan.core') {
        context.addIssue({
          code: 'custom',
          path: ['entries', entryIndex, 'additionalEntryGroupIds', groupIndex],
          message: `An entry lists Entry Group ${groupId} once and never the core`,
        });
      }
      groupIds.add(groupId);
    });

    const entryCoreVersions = new Set<string>();
    const locatorKeys = new Set<string>();
    entry.bindings.forEach((binding, bindingIndex) => {
      const locatorKey = locatorIdentityKey(binding.sourceLocator);
      locatorKeys.add(locatorKey);
      const existingLocatorOwner = locatorOwners.get(locatorKey);
      if (existingLocatorOwner && existingLocatorOwner !== entry.entryId) {
        context.addIssue({
          code: 'custom',
          path: ['entries', entryIndex, 'bindings', bindingIndex, 'sourceLocator'],
          message: `Exact source locator already belongs to ${existingLocatorOwner}`,
        });
      }
      locatorOwners.set(locatorKey, entry.entryId);

      binding.coreVersions.forEach((coreVersion, versionIndex) => {
        if (entryCoreVersions.has(coreVersion)) {
          context.addIssue({
            code: 'custom',
            path: [
              'entries',
              entryIndex,
              'bindings',
              bindingIndex,
              'coreVersions',
              versionIndex,
            ],
            message: `Entry has more than one binding for ${coreVersion}`,
          });
        }
        entryCoreVersions.add(coreVersion);

        const sourceKey = [
          coreVersion,
          binding.sourceLocator.sourceType,
          binding.sourceLocator.sourceId,
        ].join(':');
        const existingSourceOwner = versionSourceOwners.get(sourceKey);
        if (existingSourceOwner && existingSourceOwner !== entry.entryId) {
          context.addIssue({
            code: 'custom',
            path: ['entries', entryIndex, 'bindings', bindingIndex, 'sourceLocator'],
            message: `${sourceKey} already belongs to ${existingSourceOwner}`,
          });
        }
        versionSourceOwners.set(sourceKey, entry.entryId);
      });
    });

    if (
      locatorKeys.size > 1
      && !APPROVED_MULTI_LOCATOR_ENTRY_IDS.has(entry.entryId)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['entries', entryIndex, 'bindings'],
        message: 'Only explicitly reviewed identity evolutions may reuse an entryId',
      });
    }
  });
});

export type CardManifestCoreVersion = z.infer<typeof coreVersionSchema>;
export type V1CardComponentId = z.infer<typeof v1CardComponentIdSchema>;
type BuiltinEntryRegistry = z.infer<typeof builtinEntryRegistrySchema>;
type ReviewedBuiltinEntry = BuiltinEntryRegistry['entries'][number];
type ReviewedBuiltinEntryBinding = ReviewedBuiltinEntry['bindings'][number];

/**
 * The JSON file is the reviewed, checked-in identity authority. Production
 * code never derives an entryId from a source name, numeric ID, UUID, or array
 * position. Candidate generation lives in a separate build-only script.
 */
export const BUILTIN_ENTRY_REGISTRY = builtinEntryRegistrySchema.parse(
  reviewedRegistryJson,
);

type BoundEntry = Readonly<{
  entryId: string;
  kind: ReviewedBuiltinEntry['kind'];
  componentId: V1CardComponentId;
  /** Every Entry Group that lists the entry in a single-core manifest, `componentId` first. */
  entryGroupIds: readonly V1CardComponentId[];
  sourceLocator: ReviewedBuiltinEntryBinding['sourceLocator'];
}>;

const entriesByVersion = new Map<CardManifestCoreVersion, BoundEntry[]>();
for (const { entryId, kind, componentId, additionalEntryGroupIds, bindings } of BUILTIN_ENTRY_REGISTRY.entries) {
  const entryGroupIds = Object.freeze([componentId, ...(additionalEntryGroupIds ?? [])]);
  for (const { coreVersions, sourceLocator } of bindings) {
    for (const version of coreVersions) {
      const entry = { entryId, kind, componentId, entryGroupIds, sourceLocator };
      const entries = entriesByVersion.get(version);
      if (entries) entries.push(entry);
      else entriesByVersion.set(version, [entry]);
    }
  }
}

export function getReviewedBuiltinEntriesForCoreVersion(coreVersion: CardManifestCoreVersion): readonly BoundEntry[] {
  return entriesByVersion.get(coreVersion) ?? [];
}
