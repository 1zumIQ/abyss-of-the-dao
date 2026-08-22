import { REGISTERED_VERSION_KEYS } from '@daoyuan/catalog/versioning';
import { wellFormedUnicodeTextSchema } from '@daoyuan/schema/text';
import { z } from 'zod';

import reviewedRegistryJson from './builtin-entry-registry.json';
import {
  builtinEntryIdSchema,
  cardComponentIdSchema,
} from '@daoyuan/catalog-data/workshop-card-manifests';

export const BUILTIN_ENTRY_REGISTRY_SCHEMA_VERSION = 1 as const;

export const V1_CARD_COMPONENT_IDS = [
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
] as const;

const catalogVersionSchema = z.enum(REGISTERED_VERSION_KEYS);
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
  catalogVersions: z.array(catalogVersionSchema).min(1),
  sourceLocator: worldbookSourceLocatorSchema,
});

const versionedRegexBindingSchema = z.strictObject({
  catalogVersions: z.array(catalogVersionSchema).min(1),
  sourceLocator: regexSourceLocatorSchema,
});

const registryEntrySchema = z.discriminatedUnion('kind', [
  z.strictObject({
    entryId: builtinEntryIdSchema,
    kind: z.literal('worldbook'),
    componentId: v1CardComponentIdSchema,
    bindings: z.array(versionedWorldbookBindingSchema).min(1),
  }),
  z.strictObject({
    entryId: builtinEntryIdSchema,
    kind: z.literal('character'),
    componentId: v1CardComponentIdSchema,
    bindings: z.array(versionedWorldbookBindingSchema).min(1),
  }),
  z.strictObject({
    entryId: builtinEntryIdSchema,
    kind: z.literal('regex'),
    componentId: v1CardComponentIdSchema,
    bindings: z.array(versionedRegexBindingSchema).min(1),
  }),
]);

const APPROVED_MULTI_LOCATOR_ENTRY_IDS = new Set<string>([
  'daoyuan.worldbook.详细人物设定_商心慈',
  'daoyuan.regex.mvu_statusbar',
  'daoyuan.regex.开局创造人物2',
]);

function locatorIdentityKey(locator: Readonly<{
  sourceType: 'worldbook' | 'regex';
  sourceId: number | string;
  sourceName: string;
}>): string {
  return `${locator.sourceType}:${locator.sourceId}:${locator.sourceName}`;
}

export const builtinEntryRegistrySchemaV1 = z.strictObject({
  schemaVersion: z.literal(BUILTIN_ENTRY_REGISTRY_SCHEMA_VERSION),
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

    const entryCatalogVersions = new Set<string>();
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

      binding.catalogVersions.forEach((catalogVersion, versionIndex) => {
        if (entryCatalogVersions.has(catalogVersion)) {
          context.addIssue({
            code: 'custom',
            path: [
              'entries',
              entryIndex,
              'bindings',
              bindingIndex,
              'catalogVersions',
              versionIndex,
            ],
            message: `Entry has more than one binding for ${catalogVersion}`,
          });
        }
        entryCatalogVersions.add(catalogVersion);

        const sourceKey = [
          catalogVersion,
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

export type CatalogVersionKey = z.infer<typeof catalogVersionSchema>;
export type V1CardComponentId = z.infer<typeof v1CardComponentIdSchema>;
export type BuiltinEntryRegistryV1 = z.infer<typeof builtinEntryRegistrySchemaV1>;
export type ReviewedBuiltinEntry = BuiltinEntryRegistryV1['entries'][number];
export type ReviewedBuiltinEntryBinding = ReviewedBuiltinEntry['bindings'][number];

/**
 * The JSON file is the reviewed, checked-in identity authority. Production
 * code never derives an entryId from a source name, numeric ID, UUID, or array
 * position. Candidate generation lives in a separate build-only script.
 */
export const BUILTIN_ENTRY_REGISTRY = builtinEntryRegistrySchemaV1.parse(
  reviewedRegistryJson,
);

export function getReviewedBuiltinEntriesForCatalogVersion(
  catalogVersion: CatalogVersionKey,
): ReadonlyArray<Readonly<{
  entryId: string;
  kind: ReviewedBuiltinEntry['kind'];
  componentId: V1CardComponentId;
  sourceLocator: ReviewedBuiltinEntryBinding['sourceLocator'];
}>> {
  return BUILTIN_ENTRY_REGISTRY.entries.flatMap((entry) => {
    const binding = entry.bindings.find(({ catalogVersions }) => (
      catalogVersions.includes(catalogVersion)
    ));
    if (!binding) return [];
    return [{
      entryId: entry.entryId,
      kind: entry.kind,
      componentId: entry.componentId,
      sourceLocator: binding.sourceLocator,
    }];
  });
}
