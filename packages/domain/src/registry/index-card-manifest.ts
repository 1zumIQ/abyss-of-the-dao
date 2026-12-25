import { workshopEntryContentVersionSchema } from '@daoyuan/domain/entry-content';
import { workshopTavernRegexSchemaV1 } from '@daoyuan/domain/tavern/regex';
import {
  DAOYUAN_CORE_ID,
  builtinEntryIdSchema,
  cardComponentSchemaV1,
  cardSourceDescriptorSchemaV1,
  regexSourceBindingSchemaV1,
  scriptSourceBindingSchemaV1,
  cardManifestDataSchemaV1,
  cardManifestDataSchemaV2,
  type PublishedCardManifest,
  worldbookSourceBindingSchemaV1,
  type CardManifestDataV1,
  type ManagedEntryDefinitionV1,
} from '@daoyuan/domain/card-manifest';
import {
  cardCoreVersionSchema,
} from '@daoyuan/content/versioning/card-identity';
import * as z from 'zod';

export const registryCardManifestSchemaV1 = cardManifestDataSchemaV1.refine((manifest) => manifest.contentVersion === undefined || manifest.contentVersion === 1, { message: 'Historical Registry Index requires entry-content 1' });

const regexEntryIdSchema = builtinEntryIdSchema.refine(
  (entryId) => entryId.startsWith('daoyuan.regex.'),
);
const worldbookOrCharacterEntryIdSchema = builtinEntryIdSchema.refine(
  (entryId) => !entryId.startsWith('daoyuan.regex.'),
);
const sourceRegexSchema = workshopTavernRegexSchemaV1.omit({
  id: true,
  scriptName: true,
  enabled: true,
});

const entrySchema = z.union([
  z.strictObject({
    entryId: worldbookOrCharacterEntryIdSchema,
    defaultEnabled: z.boolean().optional(),
    sourceBinding: worldbookSourceBindingSchemaV1.omit({ sourceType: true }),
  }),
  z.strictObject({
    entryId: regexEntryIdSchema,
    defaultEnabled: z.boolean().optional(),
    sourceBinding: regexSourceBindingSchemaV1.omit({ sourceType: true }),
    tavernRegex: sourceRegexSchema.optional(),
  }),
  z.strictObject({
    entryId: regexEntryIdSchema,
    defaultEnabled: z.boolean().optional(),
    derivedFromEntryId: regexEntryIdSchema,
    tavernRegex: workshopTavernRegexSchemaV1,
  }),
]);

// This is an Index wire projection; published CardManifest V1 and its hash stay
// unchanged. Validate the expanded manifest with the owning V1 schema.
export const registryCardManifestSchemaV4 = z.strictObject({
  coreVersion: cardCoreVersionSchema,
  source: z.strictObject({
    catalogVersion: cardSourceDescriptorSchemaV1.shape.catalogVersion,
    formalName: cardSourceDescriptorSchemaV1.shape.formalName,
    aliases: z.array(cardSourceDescriptorSchemaV1.shape.formalName).optional(),
    contentHash: cardSourceDescriptorSchemaV1.shape.contentHash,
  }),
  components: z.array(z.strictObject({
    id: cardComponentSchemaV1.shape.id,
    displayName: cardComponentSchemaV1.shape.displayName,
    description: cardComponentSchemaV1.shape.description,
    memberEntryIds: z.array(builtinEntryIdSchema).optional(),
    dependencies: cardComponentSchemaV1.shape.dependencies.optional(),
    conflicts: cardComponentSchemaV1.shape.conflicts.optional(),
  })),
  entries: z.array(entrySchema),
});

const scriptEntrySchema = z.strictObject({
  entryId: builtinEntryIdSchema.refine((id) => id.startsWith('daoyuan.script.')),
  defaultEnabled: z.boolean().optional(),
  sourceBinding: scriptSourceBindingSchemaV1.omit({ sourceType: true }),
});
/** Index v5 carries the same entry-content tag as the full CardManifest. */
export const registryCardManifestSchema = registryCardManifestSchemaV4.extend({
  contentVersion: workshopEntryContentVersionSchema.optional(),
  entries: z.array(z.union([entrySchema, scriptEntrySchema])),
}).superRefine((manifest, context) => {
  const parsed = cardManifestDataSchemaV1.safeParse(expandRegistryCardManifest(manifest));
  if (!parsed.success) {
    for (const issue of parsed.error.issues) context.addIssue({ ...issue });
  }
});

/**
 * Index v7 holds compact historical cards beside native ones. Both schemas are
 * strict and only a native card has `entryGroups`, so that member names the one
 * schema that can accept a card. A union would first walk every native card as
 * a compact one.
 */
export const registryCardManifestSchemaV7 = z.unknown().transform((
  card,
  context,
): z.output<typeof registryCardManifestSchema> | z.output<typeof cardManifestDataSchemaV2> => {
  const parsed = typeof card === 'object' && card !== null && 'entryGroups' in card
    ? cardManifestDataSchemaV2.safeParse(card)
    : registryCardManifestSchema.safeParse(card);
  if (parsed.success) return parsed.data;
  for (const issue of parsed.error.issues) context.addIssue({ ...issue });
  return z.NEVER;
});

/**
 * Reads only the requested card from authenticated Index wire data, where a
 * historical card is compact. A decoded `RegistryIndex` already holds expanded
 * manifests, which these schemas refuse; look the card up there instead.
 */
export function selectedRegistryCardManifest(
  index: Readonly<{ schemaVersion: 1 | 2 | 3 | 4 | 5 | 6 | 7; cardManifests: readonly unknown[] }>,
  coreVersion: string,
): PublishedCardManifest | undefined {
  const matches = index.cardManifests.filter(card =>
    typeof card === 'object' && card !== null && 'coreVersion' in card && card.coreVersion === coreVersion);
  if (matches.length === 0) return undefined;
  if (matches.length !== 1) throw new TypeError('Ambiguous Registry CardManifest');
  const [card] = matches;
  switch (index.schemaVersion) {
    case 1:
    case 2:
    case 3: return registryCardManifestSchemaV1.parse(card);
    case 4: return registryCardManifestSchemaV1.parse(expandRegistryCardManifest(registryCardManifestSchemaV4.parse(card)));
    case 5:
    case 6: return expandRegistryCardManifest(registryCardManifestSchema.parse(card));
    case 7: {
      const manifest = registryCardManifestSchemaV7.parse(card);
      return 'entryGroups' in manifest ? manifest : expandRegistryCardManifest(manifest);
    }
  }
}

type CompactManifest = z.infer<typeof registryCardManifestSchema>;
type CompactEntry = CompactManifest['entries'][number];

function compactEntry(entry: ManagedEntryDefinitionV1): CompactEntry {
  const common = {
    entryId: entry.entryId,
    ...(entry.defaultEnabled ? {} : { defaultEnabled: false }),
  };
  if (entry.provenance === 'build-generated') {
    return {
      ...common,
      derivedFromEntryId: entry.derivedFromEntryId,
      tavernRegex: entry.tavernRegex,
    };
  }
  const source = {
    sourceName: entry.sourceBinding.sourceName,
    contentHash: entry.sourceBinding.contentHash,
    ...(entry.sourceBinding.tavernObservableHash === undefined ? {} : {
      tavernObservableHash: entry.sourceBinding.tavernObservableHash,
    }),
  };
  if (entry.kind === 'script') {
    return { ...common, sourceBinding: { ...source, sourceId: entry.sourceBinding.sourceId } };
  }
  if (entry.kind !== 'regex') {
    return {
      ...common,
      sourceBinding: { ...source, sourceId: entry.sourceBinding.sourceId },
    };
  }
  return {
    ...common,
    sourceBinding: { ...source, sourceId: entry.sourceBinding.sourceId },
    ...(entry.tavernRegex === undefined ? {} : {
      tavernRegex: {
        findRegex: entry.tavernRegex.findRegex,
        replaceString: entry.tavernRegex.replaceString,
        trimStrings: entry.tavernRegex.trimStrings,
        source: entry.tavernRegex.source,
        destination: entry.tavernRegex.destination,
        runOnEdit: entry.tavernRegex.runOnEdit,
        minDepth: entry.tavernRegex.minDepth,
        maxDepth: entry.tavernRegex.maxDepth,
      },
    }),
  };
}

export function compactRegistryCardManifest(
  manifest: CardManifestDataV1,
): CompactManifest {
  return {
    ...(manifest.contentVersion === undefined ? {} : { contentVersion: manifest.contentVersion }),
    coreVersion: manifest.coreVersion,
    source: {
      catalogVersion: manifest.source.catalogVersion,
      formalName: manifest.source.formalName,
      contentHash: manifest.source.contentHash,
      ...(manifest.source.aliases.length ? { aliases: manifest.source.aliases } : {}),
    },
    components: manifest.components.map((component) => ({
      id: component.id,
      displayName: component.displayName,
      description: component.description,
      ...(component.memberEntryIds.length ? { memberEntryIds: component.memberEntryIds } : {}),
      ...(Object.keys(component.dependencies).length ? { dependencies: component.dependencies } : {}),
      ...(Object.keys(component.conflicts).length ? { conflicts: component.conflicts } : {}),
    })),
    entries: manifest.entries.map(compactEntry),
  };
}

function expandEntry(entry: CompactEntry): ManagedEntryDefinitionV1 {
  const common = {
    entryId: entry.entryId,
    defaultEnabled: entry.defaultEnabled ?? true,
  };
  if ('derivedFromEntryId' in entry) {
    return {
      ...common,
      kind: 'regex',
      provenance: 'build-generated',
      derivedFromEntryId: entry.derivedFromEntryId,
      tavernRegex: entry.tavernRegex,
    };
  }
  if (entry.entryId.startsWith('daoyuan.script.') && typeof entry.sourceBinding.sourceId === 'string') {
    return {
      ...common,
      kind: 'script',
      provenance: 'source-backed',
      sourceBinding: { ...entry.sourceBinding, sourceType: 'script', sourceId: entry.sourceBinding.sourceId },
    };
  }
  if (typeof entry.sourceBinding.sourceId === 'string') {
    return {
      ...common,
      kind: 'regex',
      provenance: 'source-backed',
      sourceBinding: {
        ...entry.sourceBinding,
        sourceType: 'regex',
        sourceId: entry.sourceBinding.sourceId,
      },
      ...('tavernRegex' in entry && entry.tavernRegex !== undefined ? {
        tavernRegex: {
          id: entry.sourceBinding.sourceId,
          scriptName: entry.sourceBinding.sourceName,
          enabled: common.defaultEnabled,
          ...entry.tavernRegex,
        },
      } : {}),
    };
  }
  return {
    ...common,
    kind: entry.entryId.startsWith('daoyuan.character.') ? 'character' : 'worldbook',
    provenance: 'source-backed',
    sourceBinding: {
      ...entry.sourceBinding,
      sourceType: 'worldbook',
      sourceId: entry.sourceBinding.sourceId,
    },
  };
}

export function expandRegistryCardManifest(
  manifest: CompactManifest,
): CardManifestDataV1 {
  return {
    ...(manifest.contentVersion === undefined ? {} : { contentVersion: manifest.contentVersion }),
    coreVersion: manifest.coreVersion,
    source: { ...manifest.source, aliases: manifest.source.aliases ?? [] },
    components: manifest.components.map((component) => ({
      ...component,
      required: component.id === DAOYUAN_CORE_ID,
      memberEntryIds: component.memberEntryIds ?? [],
      dependencies: component.dependencies ?? {},
      conflicts: component.conflicts ?? {},
    })),
    entries: manifest.entries.map(expandEntry),
  };
}
