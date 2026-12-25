import { DAOYUAN_CORE_ID, CARD_COMPONENT_ID_PATTERN, builtinEntryIdPattern } from '@daoyuan/content/workshop-identity';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  installableWorkshopEntryKindSchemaAt,
  installableWorkshopEntryKindsAt,
  workshopEntryContentVersionSchema,
  type WorkshopEntryContentVersion,
} from '@daoyuan/domain/entry-content';
import { semverRangeSchema } from '@daoyuan/domain/mod-content/semver-policy';
import {
  createVersionedEnvelopeCodec,
  type SchemaEnvelope,
} from '@daoyuan/schema/versioned-envelope';
import { compareUtf16CodeUnits, normalizedTextSchema } from '@daoyuan/schema/text';
import {
  REGISTERED_VERSION_KEYS,
} from '@daoyuan/content/versioning';
import {
  cardCoreVersionSchema,
  cardSourceNameSchema,
} from '@daoyuan/content/versioning/card-identity';
import { workshopTavernRegexSchemaV1 } from '@daoyuan/domain/tavern/regex';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  workshopCharacterPoolFindRegex,
} from '@daoyuan/domain/tavern/character-regex-contract';
import semver from 'semver';
import * as z from 'zod';

import {
  createKnownDependencyGraph,
  findDependencyCycle,
} from './dependency-graph';
import { getCardManifestRegistration } from '@daoyuan/content/versioning/cards';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';

export const CARD_MANIFEST_SCHEMA_VERSION = 1 as const;
export const CARD_COMPONENT_DISPLAY_NAME_MAX_LENGTH = 256;
export const CARD_COMPONENT_DESCRIPTION_MAX_LENGTH = 1_024;

const cardManifestLabelSchema = normalizedTextSchema
  .min(1)
  .refine((value) => value === value.trim(), {
    message: 'Label must not have surrounding whitespace',
  });

const labelSchema = cardManifestLabelSchema;

export const cardComponentDisplayNameSchema = labelSchema
  .max(CARD_COMPONENT_DISPLAY_NAME_MAX_LENGTH);

export const cardComponentDescriptionSchema = normalizedTextSchema
  .max(CARD_COMPONENT_DESCRIPTION_MAX_LENGTH);

export const cardComponentIdSchema = z.string().regex(
  CARD_COMPONENT_ID_PATTERN,
  'Expected a stable DaoYuan group or component ID',
).refine((value) => value.normalize('NFC') === value, {
  message: 'Group or component ID must use NFC normalization',
});

export const resolverNodeIdSchema = z.union([
  cardComponentIdSchema,
  packageIdSchemaV1,
]);

export const builtinEntryIdSchema = z.string().regex(
  builtinEntryIdPattern(installableWorkshopEntryKindsAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION).join('|')),
  'Expected a stable DaoYuan built-in entry ID',
).refine((value) => value.normalize('NFC') === value, {
  message: 'Built-in entry ID must use NFC normalization',
});

const worldbookEntryIdSchema = z.string().regex(builtinEntryIdPattern('worldbook')).refine((value) => value.normalize('NFC') === value);

const characterEntryIdSchema = z.string().regex(builtinEntryIdPattern('character')).refine((value) => value.normalize('NFC') === value);

const regexEntryIdSchema = z.string().regex(builtinEntryIdPattern('regex')).refine((value) => value.normalize('NFC') === value);

export const sourceContentHashSchema = z.string().regex(/^sha256:[0-9a-f]{64}$/);

const cardSourceAliasSchemaV1 = z.array(cardSourceNameSchema)
  .superRefine((aliases, context) => {
    const seen = new Set<string>();
    aliases.forEach((alias, index) => {
      if (seen.has(alias)) {
        context.addIssue({
          code: 'custom',
          path: [index],
          message: `Duplicate card source alias: ${alias}`,
        });
      }
      if (
        index > 0
        && compareUtf16CodeUnits(aliases[index - 1]!, alias) >= 0
      ) {
        context.addIssue({
          code: 'custom',
          path: [index],
          message: 'Card source aliases must use unique binary sort order',
        });
      }
      seen.add(alias);
    });
  });

export const cardSourceDescriptorSchemaV1 = z.strictObject({
  catalogVersion: z.enum(REGISTERED_VERSION_KEYS),
  formalName: cardSourceNameSchema,
  aliases: cardSourceAliasSchemaV1,
  contentHash: sourceContentHashSchema,
}).superRefine((source, context) => {
  source.aliases.forEach((alias, index) => {
    if (alias === source.formalName) {
      context.addIssue({
        code: 'custom',
        path: ['aliases', index],
        message: 'A card source alias must differ from the formal name',
      });
    }
  });
});

const lowercaseUuidV4Schema = z.uuidv4().refine(
  (value) => value === value.toLowerCase(),
  { message: 'Source Regex ID must be a lowercase UUIDv4' },
);

/**
 * The base-card collections a source binding names: the card's Worldbook
 * entries, Regexes and Tavern Helper scripts, in the order a CardManifest
 * lists its source-backed entries.
 */
export const CARD_SOURCE_TYPES = Object.freeze(['worldbook', 'regex', 'script'] as const);
export type CardSourceType = typeof CARD_SOURCE_TYPES[number];

// A source plan locates raw records. A signed binding also carries the original
// hash, may bind its Tavern projection and requires a canonical source name.
const worldbookLocator = z.strictObject({
  sourceType: z.literal('worldbook'),
  sourceId: z.number().int().nonnegative(),
  sourceName: z.string(),
});
const regexLocator = z.strictObject({
  sourceType: z.literal('regex'),
  sourceId: lowercaseUuidV4Schema,
  sourceName: z.string(),
});
export const cardSourceLocators = {
  worldbook: worldbookLocator,
  regex: regexLocator,
  script: regexLocator.extend({ sourceType: z.literal('script') }),
} satisfies Record<CardSourceType, z.ZodObject>;

export type CardSourceLocator = z.output<(typeof cardSourceLocators)[CardSourceType]>;

export function cardSourceIdKey(sourceType: CardSourceType, sourceId: CardSourceLocator['sourceId']): string {
  return `${sourceType}:${sourceId}`;
}

/** Inheritance requires the name as well as a unique position in the source collection. */
export function cardSourceLocatorKey(locator: CardSourceLocator): string {
  return `${cardSourceIdKey(locator.sourceType, locator.sourceId)}:${locator.sourceName}`;
}

const bindingFields = {
  sourceName: cardSourceNameSchema,
  contentHash: sourceContentHashSchema,
  tavernObservableHash: sourceContentHashSchema.optional(),
};
export const worldbookSourceBindingSchemaV1 = cardSourceLocators.worldbook.extend(bindingFields);
export const regexSourceBindingSchemaV1 = cardSourceLocators.regex.extend(bindingFields);
export const scriptSourceBindingSchemaV1 = cardSourceLocators.script.extend(bindingFields);

export const sourceBindingSchemaV1 = z.discriminatedUnion('sourceType', [
  worldbookSourceBindingSchemaV1,
  regexSourceBindingSchemaV1,
  scriptSourceBindingSchemaV1,
]);

export const sourceBackedManagedEntryDefinitionSchemaV1 = z.discriminatedUnion('kind', [
  z.strictObject({
    entryId: builtinEntryIdSchema.refine((id) => id.startsWith('daoyuan.script.')),
    kind: z.literal('script'),
    provenance: z.literal('source-backed'),
    defaultEnabled: z.boolean(),
    sourceBinding: scriptSourceBindingSchemaV1,
  }),
  z.strictObject({
    entryId: worldbookEntryIdSchema,
    kind: z.literal('worldbook'),
    provenance: z.literal('source-backed'),
    defaultEnabled: z.boolean(),
    sourceBinding: worldbookSourceBindingSchemaV1,
  }),
  z.strictObject({
    entryId: characterEntryIdSchema,
    kind: z.literal('character'),
    provenance: z.literal('source-backed'),
    defaultEnabled: z.boolean(),
    sourceBinding: worldbookSourceBindingSchemaV1,
  }),
  z.strictObject({
    entryId: regexEntryIdSchema,
    kind: z.literal('regex'),
    provenance: z.literal('source-backed'),
    defaultEnabled: z.boolean(),
    sourceBinding: regexSourceBindingSchemaV1,
    tavernRegex: workshopTavernRegexSchemaV1.optional(),
  }),
]);

/** A Regex entry's manifest facts must agree with its normalized Tavern target. */
export function addManagedRegexEntryIssues(
  entry: z.infer<typeof sourceBackedManagedEntryDefinitionSchemaV1> | Readonly<{
    kind: 'regex';
    provenance: 'build-generated';
    defaultEnabled: boolean;
    tavernRegex: z.infer<typeof workshopTavernRegexSchemaV1>;
  }>,
  context: z.RefinementCtx,
): void {
  if (entry.kind !== 'regex') return;
  if (entry.tavernRegex && entry.defaultEnabled !== entry.tavernRegex.enabled) {
    context.addIssue({
      code: 'custom',
      path: ['defaultEnabled'],
      message: 'Regex default state must match its normalized Tavern target',
    });
  }
  if (
    entry.provenance === 'source-backed'
    && entry.tavernRegex
    && (
      entry.tavernRegex.id !== entry.sourceBinding.sourceId
      || entry.tavernRegex.scriptName !== entry.sourceBinding.sourceName
    )
  ) {
    context.addIssue({
      code: 'custom',
      path: ['tavernRegex'],
      message: 'Source-backed Regex target must preserve its exact source locator',
    });
  }
}

export const managedEntryDefinitionSchemaV1 = z.union([
  sourceBackedManagedEntryDefinitionSchemaV1,
  z.strictObject({
    entryId: regexEntryIdSchema,
    kind: z.literal('regex'),
    provenance: z.literal('build-generated'),
    defaultEnabled: z.boolean(),
    derivedFromEntryId: regexEntryIdSchema,
    tavernRegex: workshopTavernRegexSchemaV1,
  }),
]).superRefine(addManagedRegexEntryIssues);

export const resolverRelationMapSchemaV1 = z.record(
  resolverNodeIdSchema,
  semverRangeSchema,
);

function addDuplicateIssues(
  values: readonly string[],
  context: z.RefinementCtx,
): void {
  const seen = new Set<string>();
  values.forEach((value, index) => {
    if (seen.has(value)) {
      context.addIssue({
        code: 'custom',
        path: [index],
        message: `Duplicate value: ${value}`,
      });
      return;
    }
    seen.add(value);
  });
}

export const cardComponentSchemaV1 = z.strictObject({
  id: cardComponentIdSchema,
  displayName: cardComponentDisplayNameSchema,
  description: cardComponentDescriptionSchema,
  required: z.boolean(),
  memberEntryIds: z.array(builtinEntryIdSchema)
    .superRefine(addDuplicateIssues),
  dependencies: resolverRelationMapSchemaV1,
  conflicts: resolverRelationMapSchemaV1,
}).superRefine((component, context) => {
  for (const dependencyId of Object.keys(component.dependencies)) {
    if (dependencyId === component.id) {
      context.addIssue({
        code: 'custom',
        path: ['dependencies', dependencyId],
        message: 'A CardComponent cannot depend on itself',
      });
    }
    if (Object.hasOwn(component.conflicts, dependencyId)) {
      context.addIssue({
        code: 'custom',
        path: ['conflicts', dependencyId],
        message: 'A node cannot be both a dependency and a conflict',
      });
    }
  }

  if (Object.hasOwn(component.conflicts, component.id)) {
    context.addIssue({
      code: 'custom',
      path: ['conflicts', component.id],
      message: 'A CardComponent cannot conflict with itself',
    });
  }
});

/** The entry kinds a manifest admits are those its entry-content version installs. */
export function addUnadmittedEntryKindIssues(
  entries: readonly Readonly<{ kind: string }>[],
  contentVersion: WorkshopEntryContentVersion | undefined,
  context: z.RefinementCtx,
  path: readonly PropertyKey[] = ['entries'],
): void {
  const kinds = installableWorkshopEntryKindSchemaAt(contentVersion ?? 1);
  entries.forEach((entry, index) => {
    if (!kinds.safeParse(entry.kind).success) {
      context.addIssue({
        code: 'custom',
        path: [...path, index, 'kind'],
        message: 'Entry kind is not admitted by the manifest entry-content version',
      });
    }
  });
}

/**
 * The entry inventory rules of every CardManifest version: a registered
 * catalog series, unique entry IDs, admitted kinds and one stable identity per
 * source record. V1 build-generated entries bind no source record.
 */
export function addCardEntryInventoryIssues(
  manifest: Readonly<{
    coreVersion: string;
    source: Readonly<{ catalogVersion: string }>;
    contentVersion?: WorkshopEntryContentVersion | undefined;
    entries: readonly Readonly<{ entryId: string; kind: string; sourceBinding?: Pick<SourceBindingV1, 'sourceType' | 'sourceId'> }>[];
  }>,
  context: z.RefinementCtx,
): void {
  if (getCardManifestRegistration(manifest.coreVersion)?.catalogVersion !== manifest.source.catalogVersion) {
    context.addIssue({
      code: 'custom',
      path: ['source', 'catalogVersion'],
      message: `CardManifest series does not register core ${manifest.coreVersion}`,
    });
  }
  addUnadmittedEntryKindIssues(manifest.entries, manifest.contentVersion, context);
  const entryIds = new Set<string>();
  const sourceOwners = new Map<string, string>();
  manifest.entries.forEach(({ entryId, sourceBinding }, index) => {
    if (entryIds.has(entryId)) {
      context.addIssue({
        code: 'custom',
        path: ['entries', index, 'entryId'],
        message: `Duplicate managed entry ID: ${entryId}`,
      });
    }
    entryIds.add(entryId);
    if (sourceBinding === undefined) return;
    const sourceKey = cardSourceIdKey(sourceBinding.sourceType, sourceBinding.sourceId);
    const owner = sourceOwners.get(sourceKey);
    if (owner !== undefined) {
      context.addIssue({
        code: 'custom',
        path: ['entries', index, 'sourceBinding', 'sourceId'],
        message: `Source entry already has stable identity ${owner}`,
      });
    }
    sourceOwners.set(sourceKey, entryId);
  });
}

function addCardManifestDataIssues(
  manifest: z.output<typeof cardManifestDataBaseSchemaV1>,
  context: z.RefinementCtx,
): void {
    const componentsById = new Map<string, z.infer<typeof cardComponentSchemaV1>>();
    manifest.components.forEach((component, index) => {
      if (componentsById.has(component.id)) {
        context.addIssue({
          code: 'custom',
          path: ['components', index, 'id'],
          message: `Duplicate CardComponent ID: ${component.id}`,
        });
        return;
      }
      componentsById.set(component.id, component);
    });

    const dependencyCycle = findDependencyCycle(
      createKnownDependencyGraph([...componentsById.values()]),
    );
    if (dependencyCycle) {
      context.addIssue({
        code: 'custom',
        path: ['components'],
        message: `CardComponent dependency cycle: ${dependencyCycle.join(' -> ')}`,
      });
    }

    const core = componentsById.get(DAOYUAN_CORE_ID);
    if (!core) {
      context.addIssue({
        code: 'custom',
        path: ['components'],
        message: 'CardManifest must contain daoyuan.core',
      });
    } else if (!core.required) {
      context.addIssue({
        code: 'custom',
        path: ['components', manifest.components.indexOf(core), 'required'],
        message: 'daoyuan.core must be required',
      });
    }
    if (core && Object.keys(core.dependencies).length > 0) {
      context.addIssue({
        code: 'custom',
        path: ['components', manifest.components.indexOf(core), 'dependencies'],
        message: 'daoyuan.core cannot depend on another resolver node',
      });
    }

    manifest.components.forEach((component, index) => {
      if (component.id !== DAOYUAN_CORE_ID && component.required) {
        context.addIssue({
          code: 'custom',
          path: ['components', index, 'required'],
          message: 'daoyuan.core is the only required CardComponent',
        });
      }

      for (const [dependencyId, range] of Object.entries(component.dependencies)) {
        if (!dependencyId.startsWith('daoyuan.')) continue;
        if (!componentsById.has(dependencyId)) {
          context.addIssue({
            code: 'custom',
            path: ['components', index, 'dependencies', dependencyId],
            message: `Unknown CardComponent dependency: ${dependencyId}`,
          });
          continue;
        }
        if (!semver.satisfies(manifest.coreVersion, range)) {
          context.addIssue({
            code: 'custom',
            path: ['components', index, 'dependencies', dependencyId],
            message: `Dependency range does not include core ${manifest.coreVersion}`,
          });
        }
      }

      for (const conflictId of Object.keys(component.conflicts)) {
        if (conflictId.startsWith('daoyuan.') && !componentsById.has(conflictId)) {
          context.addIssue({
            code: 'custom',
            path: ['components', index, 'conflicts', conflictId],
            message: `Unknown CardComponent conflict: ${conflictId}`,
          });
        }
      }
    });

    const entriesByStableId = new Map(manifest.entries.map((entry) => [entry.entryId, entry]));
    const generatedOwners = new Map<string, string>();
    manifest.entries.forEach((entry, index) => {
      if (entry.provenance !== 'build-generated') return;
      const sourceEntry = entriesByStableId.get(entry.derivedFromEntryId);
      if (
        !sourceEntry
        || sourceEntry.kind !== 'regex'
        || sourceEntry.provenance !== 'source-backed'
        || !sourceEntry.tavernRegex
      ) {
        context.addIssue({
          code: 'custom',
          path: ['entries', index, 'derivedFromEntryId'],
          message: 'Generated Regex must derive from a source-backed Regex in the same manifest',
        });
        return;
      }
      const existingGeneratedOwner = generatedOwners.get(entry.derivedFromEntryId);
      if (existingGeneratedOwner) {
        context.addIssue({
          code: 'custom',
          path: ['entries', index, 'derivedFromEntryId'],
          message: `Source Regex already has generated implementation ${existingGeneratedOwner}`,
        });
      }
      generatedOwners.set(entry.derivedFromEntryId, entry.entryId);

      if (
        entry.tavernRegex.id !== sourceEntry.tavernRegex.id
        || entry.tavernRegex.scriptName !== sourceEntry.tavernRegex.scriptName
      ) {
        context.addIssue({
          code: 'custom',
          path: ['entries', index, 'tavernRegex'],
          message: 'Generated Regex must preserve its source UUID and script name',
        });
      }
      // A reviewed character-pool slot may also carry its corrected global find
      // expression; manifests published before the correction keep the source's.
      const reviewedSlot = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.find(
        ({ generatedEntryId }) => generatedEntryId === entry.entryId,
      )?.slot;
      const reviewedFindRegex = reviewedSlot === undefined
        ? undefined
        : workshopCharacterPoolFindRegex(reviewedSlot);
      const sourceComparable = {
        ...sourceEntry.tavernRegex,
        findRegex: entry.tavernRegex.findRegex === reviewedFindRegex
          ? entry.tavernRegex.findRegex
          : sourceEntry.tavernRegex.findRegex,
        replaceString: entry.tavernRegex.replaceString,
      };
      if (JSON.stringify(sourceComparable) !== JSON.stringify(entry.tavernRegex)) {
        context.addIssue({
          code: 'custom',
          path: ['entries', index, 'tavernRegex'],
          message: 'Generated Regex may differ from its source only by replacement content and its reviewed find expression',
        });
      }
    });

    const entryOwners = new Map<string, string>();
    manifest.components.forEach((component, componentIndex) => {
      component.memberEntryIds.forEach((entryId, memberIndex) => {
        if (!entriesByStableId.has(entryId)) {
          context.addIssue({
            code: 'custom',
            path: ['components', componentIndex, 'memberEntryIds', memberIndex],
            message: `Unknown managed entry: ${entryId}`,
          });
          return;
        }

        const existingOwner = entryOwners.get(entryId);
        if (existingOwner) {
          context.addIssue({
            code: 'custom',
            path: ['components', componentIndex, 'memberEntryIds', memberIndex],
            message: `Managed entry already belongs to ${existingOwner}`,
          });
          return;
        }
        entryOwners.set(entryId, component.id);
      });
    });

    manifest.entries.forEach((entry, index) => {
      if (!entryOwners.has(entry.entryId)) {
        context.addIssue({
          code: 'custom',
          path: ['entries', index, 'entryId'],
          message: 'Every managed entry must belong to exactly one CardComponent',
        });
      }
    });
}

const cardManifestDataBaseSchemaV1 = z.strictObject({
  coreVersion: cardCoreVersionSchema,
  source: cardSourceDescriptorSchemaV1,
  components: z.array(cardComponentSchemaV1),
  contentVersion: workshopEntryContentVersionSchema.optional(),
  entries: z.array(managedEntryDefinitionSchemaV1),
});

export const cardManifestDataSchemaV1 = cardManifestDataBaseSchemaV1
  .superRefine(addCardEntryInventoryIssues)
  .superRefine(addCardManifestDataIssues);

export const cardManifestEnvelopeSchemaV1 = z.strictObject({
  schemaVersion: z.literal(CARD_MANIFEST_SCHEMA_VERSION),
  data: cardManifestDataSchemaV1,
});

export const cardManifestCodec = createVersionedEnvelopeCodec({
  schemaVersion: CARD_MANIFEST_SCHEMA_VERSION,
  dataSchema: cardManifestDataSchemaV1,
  persistedSchema: cardManifestEnvelopeSchemaV1,
});

export type CardCoreVersion = z.infer<typeof cardCoreVersionSchema>;
export type CardComponentId = z.infer<typeof cardComponentIdSchema>;
export type BuiltinEntryId = z.infer<typeof builtinEntryIdSchema>;
export type SourceContentHash = z.infer<typeof sourceContentHashSchema>;
export type CardSourceDescriptorV1 = z.infer<typeof cardSourceDescriptorSchemaV1>;
export type WorldbookSourceBindingV1 = z.infer<typeof worldbookSourceBindingSchemaV1>;
export type RegexSourceBindingV1 = z.infer<typeof regexSourceBindingSchemaV1>;
export type SourceBindingV1 = z.infer<typeof sourceBindingSchemaV1>;
export type ManagedEntryDefinitionV1 = z.infer<typeof managedEntryDefinitionSchemaV1>;
export type SourceBackedManagedEntryDefinitionV1 = z.infer<
  typeof sourceBackedManagedEntryDefinitionSchemaV1
>;
export type BuildGeneratedManagedEntryDefinitionV1 = Extract<
  ManagedEntryDefinitionV1,
  { provenance: 'build-generated' }
>;
export type CardComponentV1 = z.infer<typeof cardComponentSchemaV1>;
export type CardManifestDataV1 = z.infer<typeof cardManifestDataSchemaV1>;
export type CardManifestEnvelopeV1 = SchemaEnvelope<
  typeof CARD_MANIFEST_SCHEMA_VERSION,
  CardManifestDataV1
>;
