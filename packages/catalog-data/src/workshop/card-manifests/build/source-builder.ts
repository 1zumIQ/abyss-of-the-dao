import { createHash } from 'node:crypto';

import {
  REGISTERED_VERSION_KEYS,
  getCatalogVersionRegistration,
} from '@daoyuan/catalog/versioning';
import {
  projectWorkshopDymodRegexObservableV1,
  projectWorkshopDymodWorldbookObservableV1,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/tavern-projector';
import {
  workshopTavernObservableHashPayloadV1,
  type WorkshopTavernObservableEntryV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import { z } from 'zod';

import {
  builtinEntryIdSchema,
  cardComponentSchemaV1,
  cardCoreVersionSchema,
  cardManifestCodec,
  cardSourceNameSchema,
  canonicalizeJson,
  compareCardSourceNamesBinary,
  managedEntryDefinitionSchemaV1,
  validateCardManifestCatalogIntegrity,
  type CardComponentV1,
  type CardManifestEnvelopeV2,
  type CardSourceDescriptorV2,
  type ManagedEntryDefinitionV1,
} from '@daoyuan/catalog-data/workshop-card-manifests';

const sourceWorldbookEntrySchema = z.looseObject({
  id: z.number().int().nonnegative(),
  comment: z.string(),
  enabled: z.boolean(),
});

const sourceRegexEntrySchema = z.looseObject({
  id: z.uuidv4().refine((value) => value === value.toLowerCase()),
  scriptName: z.string(),
  disabled: z.boolean(),
});

export const cardSourceJsonSchema = z.looseObject({
  data: z.looseObject({
    name: z.string(),
    character_book: z.looseObject({
      entries: z.array(sourceWorldbookEntrySchema),
    }),
    extensions: z.looseObject({
      regex_scripts: z.array(sourceRegexEntrySchema),
    }),
  }),
});

const sourceWorldbookLocatorSchema = z.strictObject({
  sourceType: z.literal('worldbook'),
  sourceId: z.number().int().nonnegative(),
  sourceName: z.string(),
});

const sourceRegexLocatorSchema = z.strictObject({
  sourceType: z.literal('regex'),
  sourceId: z.uuidv4().refine((value) => value === value.toLowerCase()),
  sourceName: z.string(),
});

export const cardManifestSourceMappingSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    entryId: builtinEntryIdSchema,
    kind: z.literal('worldbook'),
    sourceLocator: sourceWorldbookLocatorSchema,
  }),
  z.strictObject({
    entryId: builtinEntryIdSchema,
    kind: z.literal('character'),
    sourceLocator: sourceWorldbookLocatorSchema,
  }),
  z.strictObject({
    entryId: builtinEntryIdSchema,
    kind: z.literal('regex'),
    sourceLocator: sourceRegexLocatorSchema,
  }),
]);

export const cardManifestSourcePlanSchema = z.strictObject({
  coreVersion: cardCoreVersionSchema,
  source: z.strictObject({
    catalogVersion: z.enum(REGISTERED_VERSION_KEYS),
    formalName: cardSourceNameSchema,
    aliases: z.array(cardSourceNameSchema),
  }),
  components: z.array(cardComponentSchemaV1),
  entries: z.array(cardManifestSourceMappingSchema),
});

export type CardManifestSourcePlan = z.infer<typeof cardManifestSourcePlanSchema>;

export type UnmappedWorldbookSource = Readonly<{
  sourceId: number;
  sourceName: string;
}>;

export type UnmappedRegexSource = Readonly<{
  sourceId: string;
  sourceName: string;
}>;

export type CardManifestSourceCoverage = Readonly<{
  sourceWorldbookCount: number;
  sourceRegexCount: number;
  mappedWorldbookCount: number;
  mappedRegexCount: number;
  unmappedWorldbooks: readonly UnmappedWorldbookSource[];
  unmappedRegex: readonly UnmappedRegexSource[];
}>;

export class CardManifestSourceMappingError extends Error {
  readonly code = 'INVALID_CARD_MANIFEST_SOURCE_MAPPING' as const;

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'CardManifestSourceMappingError';
  }
}

export class CardManifestSourceCoverageError extends Error {
  readonly code = 'INCOMPLETE_CARD_MANIFEST_SOURCE_COVERAGE' as const;

  constructor(readonly coverage: CardManifestSourceCoverage) {
    super(
      'CardManifest source mapping is incomplete: '
      + `${coverage.unmappedWorldbooks.length} Worldbook and `
      + `${coverage.unmappedRegex.length} Regex entries are unmapped`,
    );
    this.name = 'CardManifestSourceCoverageError';
  }
}

export function computeCardSourceRecordHash(
  sourceRecord: Readonly<Record<string, unknown>>,
): string {
  let canonicalRecord: string | undefined;
  try {
    canonicalRecord = canonicalizeJson(sourceRecord);
  } catch (error) {
    throw new CardManifestSourceMappingError(
      'Source entry cannot be represented as RFC 8785 JCS JSON',
      { cause: error },
    );
  }
  if (canonicalRecord === undefined) {
    throw new CardManifestSourceMappingError(
      'Source entry cannot be represented as RFC 8785 JCS JSON',
    );
  }
  return `sha256:${createHash('sha256').update(canonicalRecord, 'utf8').digest('hex')}`;
}

export function computeTavernObservableHash(
  entry: WorkshopTavernObservableEntryV1,
): string {
  const canonical = canonicalizeJson(workshopTavernObservableHashPayloadV1(entry));
  return `sha256:${createHash('sha256').update(canonical, 'utf8').digest('hex')}`;
}

function computeSourceTavernObservableHash(
  sourceType: 'worldbook' | 'regex',
  sourceRecord: Readonly<Record<string, unknown>>,
): string {
  try {
    return computeTavernObservableHash(
      sourceType === 'worldbook'
        ? projectWorkshopDymodWorldbookObservableV1(sourceRecord)
        : projectWorkshopDymodRegexObservableV1(sourceRecord),
    );
  } catch (error) {
    throw new CardManifestSourceMappingError(
      `Source ${sourceType} entry cannot be projected to Tavern observable content`,
      { cause: error },
    );
  }
}

function sourceMappingKey(sourceType: 'worldbook' | 'regex', sourceId: number | string): string {
  return `${sourceType}:${sourceId}`;
}

function resolveSourcePlan(
  sourceInput: unknown,
  planInput: unknown,
): Readonly<{
  components: readonly CardComponentV1[];
  coreVersion: string;
  entries: readonly ManagedEntryDefinitionV1[];
  source: CardSourceDescriptorV2;
  coverage: CardManifestSourceCoverage;
}> {
  const source = cardSourceJsonSchema.parse(sourceInput);
  const plan = cardManifestSourcePlanSchema.parse(planInput);
  const registeredCoreVersion = getCatalogVersionRegistration(
    plan.source.catalogVersion,
  ).coreVersion;
  if (registeredCoreVersion !== plan.coreVersion) {
    throw new CardManifestSourceMappingError(
      `Catalog ${plan.source.catalogVersion} does not publish core ${plan.coreVersion}`,
    );
  }
  if (source.data.name !== plan.source.formalName) {
    throw new CardManifestSourceMappingError(
      `Source card name is ${JSON.stringify(source.data.name)}, not reviewed formal name `
      + JSON.stringify(plan.source.formalName),
    );
  }

  const worldbooksById = new Map<number, Readonly<{
    entry: z.infer<typeof sourceWorldbookEntrySchema>;
    sourceIndex: number;
  }>>();
  for (const [sourceIndex, entry] of source.data.character_book.entries.entries()) {
    if (worldbooksById.has(entry.id)) {
      throw new CardManifestSourceMappingError(`Duplicate source Worldbook ID: ${entry.id}`);
    }
    worldbooksById.set(entry.id, { entry, sourceIndex });
  }

  const regexById = new Map<string, Readonly<{
    entry: z.infer<typeof sourceRegexEntrySchema>;
    sourceIndex: number;
  }>>();
  for (const [sourceIndex, entry] of source.data.extensions.regex_scripts.entries()) {
    if (regexById.has(entry.id)) {
      throw new CardManifestSourceMappingError(`Duplicate source Regex ID: ${entry.id}`);
    }
    regexById.set(entry.id, { entry, sourceIndex });
  }

  const mappedSourceKeys = new Set<string>();
  const managedEntries: Array<Readonly<{
    entry: ManagedEntryDefinitionV1;
    sourceIndex: number;
    sourceType: 'worldbook' | 'regex';
  }>> = [];

  for (const mapping of plan.entries) {
    const { sourceLocator } = mapping;
    const key = sourceMappingKey(sourceLocator.sourceType, sourceLocator.sourceId);
    if (mappedSourceKeys.has(key)) {
      throw new CardManifestSourceMappingError(
        `Source entry is mapped more than once: ${key}`,
      );
    }

    if (sourceLocator.sourceType === 'worldbook') {
      const sourceRecord = worldbooksById.get(sourceLocator.sourceId);
      if (!sourceRecord) {
        throw new CardManifestSourceMappingError(
          `Missing source Worldbook ID: ${sourceLocator.sourceId}`,
        );
      }
      const { entry: sourceEntry, sourceIndex } = sourceRecord;
      if (sourceEntry.comment !== sourceLocator.sourceName) {
        throw new CardManifestSourceMappingError(
          `Worldbook ${sourceLocator.sourceId} is named ${JSON.stringify(sourceEntry.comment)}, `
          + `not ${JSON.stringify(sourceLocator.sourceName)}`,
        );
      }

      const sourceBinding = {
        ...sourceLocator,
        contentHash: computeCardSourceRecordHash(sourceEntry),
        tavernObservableHash: computeSourceTavernObservableHash(
          'worldbook',
          sourceEntry,
        ),
      };
      managedEntries.push({
        sourceIndex,
        sourceType: 'worldbook',
        entry: managedEntryDefinitionSchemaV1.parse({
          entryId: mapping.entryId,
          kind: mapping.kind,
          defaultEnabled: sourceEntry.enabled,
          sourceBinding,
        }),
      });
    } else {
      const sourceRecord = regexById.get(sourceLocator.sourceId);
      if (!sourceRecord) {
        throw new CardManifestSourceMappingError(
          `Missing source Regex ID: ${sourceLocator.sourceId}`,
        );
      }
      const { entry: sourceEntry, sourceIndex } = sourceRecord;
      if (sourceEntry.scriptName !== sourceLocator.sourceName) {
        throw new CardManifestSourceMappingError(
          `Regex ${sourceLocator.sourceId} is named ${JSON.stringify(sourceEntry.scriptName)}, `
          + `not ${JSON.stringify(sourceLocator.sourceName)}`,
        );
      }

      managedEntries.push({
        sourceIndex,
        sourceType: 'regex',
        entry: managedEntryDefinitionSchemaV1.parse({
          entryId: mapping.entryId,
          kind: mapping.kind,
          defaultEnabled: !sourceEntry.disabled,
          sourceBinding: {
            ...sourceLocator,
            contentHash: computeCardSourceRecordHash(sourceEntry),
            tavernObservableHash: computeSourceTavernObservableHash(
              'regex',
              sourceEntry,
            ),
          },
        }),
      });
    }

    mappedSourceKeys.add(key);
  }

  const unmappedWorldbooks = source.data.character_book.entries
    .filter((entry) => !mappedSourceKeys.has(sourceMappingKey('worldbook', entry.id)))
    .map((entry) => ({ sourceId: entry.id, sourceName: entry.comment }));
  const unmappedRegex = source.data.extensions.regex_scripts
    .filter((entry) => !mappedSourceKeys.has(sourceMappingKey('regex', entry.id)))
    .map((entry) => ({ sourceId: entry.id, sourceName: entry.scriptName }));

  const sourcePositions = new Map(
    managedEntries.map(({ entry, sourceIndex, sourceType }) => [
      entry.entryId,
      { sourceIndex, sourceType },
    ]),
  );
  for (const component of plan.components) {
    const previousIndex = new Map<'worldbook' | 'regex', number>();
    for (const entryId of component.memberEntryIds) {
      const position = sourcePositions.get(entryId);
      if (!position) continue;
      const previous = previousIndex.get(position.sourceType);
      if (previous !== undefined && position.sourceIndex <= previous) {
        throw new CardManifestSourceMappingError(
          `Component ${component.id} member order does not follow source ${position.sourceType} order`,
        );
      }
      previousIndex.set(position.sourceType, position.sourceIndex);
    }
  }

  managedEntries.sort((left, right) => {
    if (left.sourceType !== right.sourceType) {
      return left.sourceType === 'worldbook' ? -1 : 1;
    }
    return left.sourceIndex - right.sourceIndex;
  });

  return {
    components: plan.components,
    coreVersion: plan.coreVersion,
    entries: managedEntries.map(({ entry }) => entry),
    source: {
      catalogVersion: plan.source.catalogVersion,
      formalName: plan.source.formalName,
      aliases: [...plan.source.aliases].sort(compareCardSourceNamesBinary),
      contentHash: computeCardSourceRecordHash(source),
    },
    coverage: {
      sourceWorldbookCount: source.data.character_book.entries.length,
      sourceRegexCount: source.data.extensions.regex_scripts.length,
      mappedWorldbookCount: source.data.character_book.entries.length - unmappedWorldbooks.length,
      mappedRegexCount: source.data.extensions.regex_scripts.length - unmappedRegex.length,
      unmappedWorldbooks,
      unmappedRegex,
    },
  };
}

export function inspectCardManifestSourceCoverage(
  sourceInput: unknown,
  planInput: unknown,
): CardManifestSourceCoverage {
  return resolveSourcePlan(sourceInput, planInput).coverage;
}

/**
 * Generates a publishable manifest only when every source Worldbook and Regex
 * entry has one reviewed mapping. There is intentionally no partial mode.
 */
export function buildCardManifestFromSource(
  sourceInput: unknown,
  planInput: unknown,
): CardManifestEnvelopeV2 {
  const resolved = resolveSourcePlan(sourceInput, planInput);
  if (
    resolved.coverage.unmappedWorldbooks.length > 0
    || resolved.coverage.unmappedRegex.length > 0
  ) {
    throw new CardManifestSourceCoverageError(resolved.coverage);
  }

  const manifest = cardManifestCodec.encode({
    coreVersion: resolved.coreVersion,
    source: resolved.source,
    components: [...resolved.components],
    entries: [...resolved.entries],
  });
  validateCardManifestCatalogIntegrity(manifest.data);
  return manifest;
}
