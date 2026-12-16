import { createHash } from 'node:crypto';

import { lowestWorkshopEntryContentVersion } from '@daoyuan/domain/entry-content';

import {
  REGISTERED_VERSION_KEYS,
} from '@daoyuan/content/versioning';
import {
  projectWorkshopDymodRegexToTavernV1,
} from '@daoyuan/rules/tavern-projection';
import { workshopDymodRegexEntrySchemaV1 } from '@daoyuan/domain/dymod/contracts';
import {
  workshopCharacterPoolFindRegex,
  workshopCharacterPoolReplaceString,
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
} from '@daoyuan/domain/tavern/character-regex-contract';
import {
  workshopTavernRegexSchemaV1,
} from '@daoyuan/domain/tavern';
import { z } from 'zod';

import {
  CARD_MANIFEST_CURRENT_SCHEMA_VERSION,
  CARD_SOURCE_TYPES,
  builtinEntryIdSchema,
  cardComponentSchemaV1,
  cardEntryGroupSchemaV1,
  cardManifestCodec,
  cardManifestEnvelopeSchemaV2,
  compareCardSourceNamesBinary,
  managedEntryDefinitionSchemaV1,
  type CardManifestEnvelopeV1,
  type CardManifestEnvelopeV2,
  type CardSourceDescriptorV1,
  type CardSourceType,
  type ManagedEntryDefinitionV1,
  type WorkshopLegacyCharacterPools,
} from '@daoyuan/domain/card-manifest';
import {
  cardCoreVersionSchema,
  cardSourceNameSchema,
} from '@daoyuan/content/versioning/card-identity';
import {
  validateDecodedCardManifestCatalogIntegrity,
  validateDecodedCardManifestCoreIntegrity,
} from '@daoyuan/rules/card-manifest-integrity';
import {
  getCardManifestRegistration,
} from '@daoyuan/content/versioning/cards';

import {
  canonicalCardSourceRecord,
  canonicalCardSourceTavernObservable,
  cardSourceJsonSchema,
  observeCardSourceScripts,
  type SourceRegexEntry,
  type SourceWorldbookEntry,
} from '../../card-source/records';

export { cardSourceJsonSchema };

const blankSourceWorldbookPlaceholderSchema = z.looseObject({
  content: z.literal(''),
  constant: z.literal(false),
  keys: z.tuple([]),
  secondary_keys: z.tuple([]),
  extensions: z.looseObject({
    automation_id: z.literal(''),
    outlet_name: z.literal(''),
    triggers: z.tuple([]),
    vectorized: z.literal(false),
  }),
});

/** A blank editor row stays in the exact source and has no managed identity. */
export function isBlankSourceWorldbookPlaceholder(entry: SourceWorldbookEntry): boolean {
  return entry.comment === '' && blankSourceWorldbookPlaceholderSchema.safeParse(entry).success;
}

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

const sourceScriptLocatorSchema = sourceRegexLocatorSchema.extend({ sourceType: z.literal('script') });

export function readCardSourceScripts(source: z.infer<typeof cardSourceJsonSchema>) {
  const scripts = observeCardSourceScripts(source);
  if (scripts === null) throw new CardManifestSourceMappingError('Source character scripts are unreadable');
  return scripts;
}

const cardManifestSourceMappingSchema = z.union([
  z.strictObject({
    entryId: builtinEntryIdSchema,
    kind: z.literal('script'),
    provenance: z.literal('source-backed'),
    sourceLocator: sourceScriptLocatorSchema,
  }),
  z.strictObject({
    entryId: builtinEntryIdSchema,
    kind: z.literal('worldbook'),
    provenance: z.literal('source-backed'),
    sourceLocator: sourceWorldbookLocatorSchema,
  }),
  z.strictObject({
    entryId: builtinEntryIdSchema,
    kind: z.literal('character'),
    provenance: z.literal('source-backed'),
    sourceLocator: sourceWorldbookLocatorSchema,
  }),
  z.strictObject({
    entryId: builtinEntryIdSchema,
    kind: z.literal('regex'),
    provenance: z.literal('source-backed'),
    sourceLocator: sourceRegexLocatorSchema,
  }),
  z.strictObject({
    entryId: builtinEntryIdSchema,
    kind: z.literal('regex'),
    provenance: z.literal('build-generated'),
    derivedFromEntryId: builtinEntryIdSchema,
    tavernRegex: workshopTavernRegexSchemaV1,
  }),
]);

const cardManifestSourcePlanIdentitySchema = {
  coreVersion: cardCoreVersionSchema,
  source: z.strictObject({
    catalogVersion: z.enum(REGISTERED_VERSION_KEYS),
    formalName: cardSourceNameSchema,
    aliases: z.array(cardSourceNameSchema),
  }),
};

/**
 * The reviewed plan of a v1 manifest: components and, for character-pool
 * cards, the build-generated Workshop Regex. Only the shipped v1 cores are
 * built from it, as the frozen reproduction of their published bytes.
 */
export const cardManifestSourcePlanSchema = z.strictObject({
  ...cardManifestSourcePlanIdentitySchema,
  components: z.array(cardComponentSchemaV1),
  entries: z.array(cardManifestSourceMappingSchema),
});

export type CardManifestSourcePlan = z.infer<typeof cardManifestSourcePlanSchema>;

/**
 * The reviewed plan of a single-core v2 manifest: source-backed entries,
 * all owned by the core, and the Entry Groups players browse them by.
 */
export const cardManifestSourcePlanSchemaV2 = z.strictObject({
  ...cardManifestSourcePlanIdentitySchema,
  entryGroups: z.array(cardEntryGroupSchemaV1),
  entries: z.array(cardManifestSourceMappingSchema.refine(
    (entry) => entry.provenance === 'source-backed',
    'A single-core manifest has only source-backed entries',
  )),
});

export type CardManifestSourcePlanV2 = z.infer<typeof cardManifestSourcePlanSchemaV2>;

type CardManifestSourceMapping = z.infer<typeof cardManifestSourceMappingSchema>;

const WORKSHOP_CHARACTER_POOL_SOURCE_ENTRY_ID_SET = new Set<string>(
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.map(
    ({ sourceEntryId }) => sourceEntryId,
  ),
);

const SUPPORTED_WORKSHOP_CHARACTER_POOL_CORE_VERSIONS = new Set<string>(
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.coreVersions,
);

type SourceBackedRegexPlanEntry = Extract<
  z.infer<typeof cardManifestSourceMappingSchema>,
  { readonly kind: 'regex'; readonly provenance: 'source-backed' }
>;

function parseLegacyCharacterPool(replaceString: string): readonly string[] {
  let names: string[];
  if (replaceString.startsWith('{{random::') && replaceString.endsWith('}}')) {
    names = replaceString.slice('{{random::'.length, -2).split('::');
  } else if (replaceString.startsWith('{{random:') && replaceString.endsWith('}}')) {
    names = replaceString.slice('{{random:'.length, -2).split(',');
  } else {
    // The authored Prompt Template starts with a literal name array. Read that
    // array as data and leave the template's selection and host calls alone.
    const literalNames = /^<%= \(\(\) => \{\s*const names = \[(\s*'[^'\\\r\n]+'(?:\s*,\s*'[^'\\\r\n]+')*)\s*\];/u
      .exec(replaceString)?.[1];
    if (literalNames === undefined || !replaceString.endsWith('})() %>')) {
      throw new CardManifestSourceMappingError(
        'Character pool Regex must use a Tavern random macro or a Prompt Template with a literal name array',
      );
    }
    names = Array.from(literalNames.matchAll(/'([^']+)'/gu), ([, name]) => name!);
  }

  if (names.some((name) => name.length === 0 || name !== name.trim())) {
    throw new CardManifestSourceMappingError(
      'Character pool Regex contains an empty or non-canonical name',
    );
  }
  return Object.freeze(names);
}

function hasCompleteUniqueCharacterMatching(
  pools: readonly (readonly string[])[],
): boolean {
  const matchedSlotByName = new Map<string, number>();
  const assign = (slotIndex: number, seenNames: Set<string>): boolean => {
    const pool = pools[slotIndex];
    if (!pool) return false;
    for (const name of pool) {
      if (seenNames.has(name)) continue;
      seenNames.add(name);
      const occupiedSlot = matchedSlotByName.get(name);
      if (
        occupiedSlot === undefined
        || assign(occupiedSlot, seenNames)
      ) {
        matchedSlotByName.set(name, slotIndex);
        return true;
      }
    }
    return false;
  };
  return pools.every((_, slotIndex) => assign(slotIndex, new Set()));
}

export function buildWorkshopCharacterPoolArtifacts(
  source: z.infer<typeof cardSourceJsonSchema>,
  coreVersion: string,
  sourcePlanEntries: readonly SourceBackedRegexPlanEntry[],
): Readonly<{
  generatedEntries: readonly Extract<
    z.infer<typeof cardManifestSourceMappingSchema>,
    { readonly provenance: 'build-generated' }
  >[];
  legacyPools: WorkshopLegacyCharacterPools;
}> {
  if (!SUPPORTED_WORKSHOP_CHARACTER_POOL_CORE_VERSIONS.has(coreVersion)) {
    throw new CardManifestSourceMappingError(
      `Core ${coreVersion} does not support Workshop character-pool injection`,
    );
  }
  const mappingsByEntryId = new Map(
    sourcePlanEntries.map((entry) => [entry.entryId, entry] as const),
  );
  const sourceRegexById = new Map(
    source.data.extensions.regex_scripts.map((entry) => [entry.id, entry] as const),
  );
  const seenPlaceholders = new Set<string>();
  const legacyPools: Array<readonly string[]> = [];
  const generatedEntries = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.map(
    ({ generatedEntryId, slot: placeholder, sourceEntryId }, slotIndex) => {
      const mapping = mappingsByEntryId.get(sourceEntryId);
      if (!mapping) {
        throw new CardManifestSourceMappingError(
          `Missing reviewed character-pool source entry: ${sourceEntryId}`,
        );
      }
      const sourceRegex = sourceRegexById.get(mapping.sourceLocator.sourceId);
      if (!sourceRegex || sourceRegex.scriptName !== mapping.sourceLocator.sourceName) {
        throw new CardManifestSourceMappingError(
          `Character-pool source locator no longer matches: ${sourceEntryId}`,
        );
      }
      const normalizedSource = workshopDymodRegexEntrySchemaV1.parse(sourceRegex);
      const generatedFindRegex = workshopCharacterPoolFindRegex(placeholder);
      // Historical cards also carry bare patterns, some with a literal /g suffix.
      if (![generatedFindRegex, generatedFindRegex.slice(1), generatedFindRegex.slice(1, -2)]
        .includes(normalizedSource.findRegex)) {
        throw new CardManifestSourceMappingError(
          `${sourceEntryId} does not target the reviewed ${placeholder} placeholder`,
        );
      }
      if (seenPlaceholders.has(placeholder)) {
        throw new CardManifestSourceMappingError(
          `Duplicate character-pool placeholder: ${placeholder}`,
        );
      }
      seenPlaceholders.add(placeholder);

      const tavernRegex = projectWorkshopDymodRegexToTavernV1(
        normalizedSource,
        normalizedSource.scriptName,
        normalizedSource.id,
        !normalizedSource.disabled,
      );
      legacyPools[slotIndex] = parseLegacyCharacterPool(
        normalizedSource.replaceString,
      );
      return cardManifestSourceMappingSchema.parse({
        entryId: generatedEntryId,
        kind: 'regex',
        provenance: 'build-generated',
        derivedFromEntryId: sourceEntryId,
        tavernRegex: {
          ...tavernRegex,
          findRegex: generatedFindRegex,
          replaceString: workshopCharacterPoolReplaceString(coreVersion, slotIndex),
        },
      });
    },
  );
  if (
    seenPlaceholders.size !== WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.length
    || legacyPools.length !== WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.length
  ) {
    throw new CardManifestSourceMappingError(
      'Character-pool Regex set is not an exact eight-slot implementation',
    );
  }
  if (!hasCompleteUniqueCharacterMatching(legacyPools)) {
    throw new CardManifestSourceMappingError(
      'Character-pool Regex set cannot produce eight unique legacy names',
    );
  }
  return {
    generatedEntries: generatedEntries as ReadonlyArray<Extract<
      z.infer<typeof cardManifestSourceMappingSchema>,
      { readonly provenance: 'build-generated' }
    >>,
    legacyPools: legacyPools as unknown as WorkshopLegacyCharacterPools,
  };
}

type UnmappedWorldbookSource = Readonly<{
  sourceId: number;
  sourceName: string;
}>;

type UnmappedRegexSource = Readonly<{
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

  constructor(readonly coverage: CardManifestSourceCoverage, options?: ErrorOptions) {
    super(
      'CardManifest source mapping is incomplete: '
      + `${coverage.unmappedWorldbooks.length} Worldbook and `
      + `${coverage.unmappedRegex.length} Regex entries are unmapped`,
      options,
    );
    this.name = 'CardManifestSourceCoverageError';
  }
}

/** The `contentHash` a source binding states: the RFC 8785 JCS SHA-256 of the exact source record. */
function computeCardSourceRecordHash(
  sourceRecord: Readonly<Record<string, unknown>>,
): string {
  let canonicalRecord: string;
  try {
    canonicalRecord = canonicalCardSourceRecord(sourceRecord);
  } catch (error) {
    throw new CardManifestSourceMappingError(
      'Source entry cannot be represented as RFC 8785 JCS JSON',
      { cause: error },
    );
  }
  return `sha256:${createHash('sha256').update(canonicalRecord, 'utf8').digest('hex')}`;
}

/**
 * The `tavernObservableHash` a source binding states: the hash of the
 * behavior the normalized Tavern reader observes in a Worldbook or Regex
 * record or body.
 */
function computeSourceTavernObservableHash(
  sourceType: 'worldbook' | 'regex',
  sourceRecord: Readonly<Record<string, unknown>>,
): string {
  try {
    const canonical = canonicalCardSourceTavernObservable(sourceType, sourceRecord);
    return `sha256:${createHash('sha256').update(canonical, 'utf8').digest('hex')}`;
  } catch (error) {
    throw new CardManifestSourceMappingError(
      `Source ${sourceType} entry cannot be projected to Tavern observable content`,
      { cause: error },
    );
  }
}

function sourceMappingKey(sourceType: CardSourceType, sourceId: number | string): string {
  return `${sourceType}:${sourceId}`;
}

type ResolvableSourcePlan = Readonly<{
  coreVersion: string;
  source: CardManifestSourcePlan['source'];
  entries: readonly CardManifestSourceMapping[];
  /** Components or Entry Groups: each lists its members in source order. */
  groupings: readonly Readonly<{ id: string; memberEntryIds: readonly string[] }>[];
}>;

function resolveSourcePlan(
  source: z.infer<typeof cardSourceJsonSchema>,
  plan: ResolvableSourcePlan,
): Readonly<{
  coreVersion: string;
  entries: readonly ManagedEntryDefinitionV1[];
  source: CardSourceDescriptorV1;
  coverage: CardManifestSourceCoverage;
}> {
  const registration = getCardManifestRegistration(plan.coreVersion);
  if (registration?.catalogVersion !== plan.source.catalogVersion) {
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
    entry: SourceWorldbookEntry;
    sourceIndex: number;
  }>>();
  for (const [sourceIndex, entry] of source.data.character_book.entries.entries()) {
    if (worldbooksById.has(entry.id)) {
      throw new CardManifestSourceMappingError(`Duplicate source Worldbook ID: ${entry.id}`);
    }
    worldbooksById.set(entry.id, { entry, sourceIndex });
  }

  const regexById = new Map<string, Readonly<{
    entry: SourceRegexEntry;
    sourceIndex: number;
  }>>();
  for (const [sourceIndex, entry] of source.data.extensions.regex_scripts.entries()) {
    if (regexById.has(entry.id)) {
      throw new CardManifestSourceMappingError(`Duplicate source Regex ID: ${entry.id}`);
    }
    regexById.set(entry.id, { entry, sourceIndex });
  }

  const scripts = readCardSourceScripts(source);
  const scriptsById = new Map(scripts.map((entry, sourceIndex) => [entry.id, { entry, sourceIndex }]));
  if (scriptsById.size !== scripts.length) throw new CardManifestSourceMappingError('Duplicate source script ID');

  const mappedSourceKeys = new Set<string>();
  const managedEntries: Array<Readonly<{
    entry: ManagedEntryDefinitionV1;
    sourceIndex: number;
    sourceType: CardSourceType;
  }>> = [];

  for (const mapping of plan.entries) {
    if (mapping.provenance === 'build-generated') continue;
    const { sourceLocator } = mapping;
    const key = sourceMappingKey(sourceLocator.sourceType, sourceLocator.sourceId);
    if (mappedSourceKeys.has(key)) {
      throw new CardManifestSourceMappingError(
        `Source entry is mapped more than once: ${key}`,
      );
    }

    if (mapping.kind === 'script') {
      const found = scriptsById.get(mapping.sourceLocator.sourceId);
      if (!found || found.entry.name !== mapping.sourceLocator.sourceName) {
        throw new CardManifestSourceMappingError(`Reviewed script locator does not match: ${mapping.entryId}`);
      }
      managedEntries.push({
        sourceIndex: found.sourceIndex,
        sourceType: 'script',
        entry: managedEntryDefinitionSchemaV1.parse({
          entryId: mapping.entryId,
          kind: 'script',
          provenance: 'source-backed',
          defaultEnabled: found.entry.enabled,
          sourceBinding: { ...mapping.sourceLocator, contentHash: computeCardSourceRecordHash(found.entry) },
        }),
      });
    } else if (sourceLocator.sourceType === 'worldbook') {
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
          provenance: 'source-backed',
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

      const shouldMaterializeTavernTarget =
        WORKSHOP_CHARACTER_POOL_SOURCE_ENTRY_ID_SET.has(mapping.entryId);
      const tavernRegex = shouldMaterializeTavernTarget
        ? (() => {
            const normalizedRegex = workshopDymodRegexEntrySchemaV1.parse(sourceEntry);
            return projectWorkshopDymodRegexToTavernV1(
              normalizedRegex,
              normalizedRegex.scriptName,
              normalizedRegex.id,
              !normalizedRegex.disabled,
            );
          })()
        : undefined;
      managedEntries.push({
        sourceIndex,
        sourceType: 'regex',
        entry: managedEntryDefinitionSchemaV1.parse({
          entryId: mapping.entryId,
          kind: mapping.kind,
          provenance: 'source-backed',
          defaultEnabled: !sourceEntry.disabled,
          sourceBinding: {
            ...sourceLocator,
            contentHash: computeCardSourceRecordHash(sourceEntry),
            tavernObservableHash: computeSourceTavernObservableHash(
              'regex',
              sourceEntry,
            ),
          },
          ...(tavernRegex
            ? { tavernRegex }
            : {}),
        }),
      });
    }

    mappedSourceKeys.add(key);
  }

  const sourceEntriesById = new Map(
    managedEntries.map(({ entry }) => [entry.entryId, entry] as const),
  );
  for (const mapping of plan.entries) {
    if (mapping.provenance !== 'build-generated') continue;
    const derivedSource = sourceEntriesById.get(mapping.derivedFromEntryId);
    if (
      !derivedSource
      || derivedSource.kind !== 'regex'
      || derivedSource.provenance !== 'source-backed'
    ) {
      throw new CardManifestSourceMappingError(
        `Generated Regex ${mapping.entryId} has no source-backed origin`,
      );
    }
    const sourcePosition = managedEntries.find(
      ({ entry }) => entry.entryId === mapping.derivedFromEntryId,
    );
    if (!sourcePosition) {
      throw new CardManifestSourceMappingError(
        `Generated Regex ${mapping.entryId} has no stable source position`,
      );
    }
    managedEntries.push({
      sourceIndex: sourcePosition.sourceIndex,
      sourceType: 'regex',
      entry: managedEntryDefinitionSchemaV1.parse({
        entryId: mapping.entryId,
        kind: 'regex',
        provenance: 'build-generated',
        defaultEnabled: mapping.tavernRegex.enabled,
        derivedFromEntryId: mapping.derivedFromEntryId,
        tavernRegex: mapping.tavernRegex,
      }),
    });
  }

  const reviewableWorldbooks = source.data.character_book.entries.filter(
    (entry) => !isBlankSourceWorldbookPlaceholder(entry),
  );
  const unmappedWorldbooks = reviewableWorldbooks
    .filter((entry) => !mappedSourceKeys.has(sourceMappingKey('worldbook', entry.id)))
    .map((entry) => ({ sourceId: entry.id, sourceName: entry.comment }));
  const unmappedRegex = source.data.extensions.regex_scripts
    .filter((entry) => !mappedSourceKeys.has(sourceMappingKey('regex', entry.id)))
    .map((entry) => ({ sourceId: entry.id, sourceName: entry.scriptName }));

  if (plan.entries.some((entry) => entry.kind === 'script')
    && scripts.some((entry) => !mappedSourceKeys.has(sourceMappingKey('script', entry.id)))) {
    throw new CardManifestSourceMappingError('Every source character script requires a reviewed mapping');
  }

  const sourcePositions = new Map(
    managedEntries.map(({ entry, sourceIndex, sourceType }) => [
      entry.entryId,
      { sourceIndex, sourceType },
    ]),
  );
  for (const grouping of plan.groupings) {
    const previousIndex = new Map<CardSourceType, number>();
    for (const entryId of grouping.memberEntryIds) {
      const position = sourcePositions.get(entryId);
      if (!position) continue;
      const previous = previousIndex.get(position.sourceType);
      if (previous !== undefined && position.sourceIndex <= previous) {
        throw new CardManifestSourceMappingError(
          `${grouping.id} member order does not follow source ${position.sourceType} order`,
        );
      }
      previousIndex.set(position.sourceType, position.sourceIndex);
    }
  }

  managedEntries.sort((left, right) => {
    if (left.sourceType !== right.sourceType) {
      return CARD_SOURCE_TYPES.indexOf(left.sourceType) - CARD_SOURCE_TYPES.indexOf(right.sourceType);
    }
    const sourceOrder = left.sourceIndex - right.sourceIndex;
    if (sourceOrder !== 0) return sourceOrder;
    return left.entry.provenance === right.entry.provenance
      ? 0
      : left.entry.provenance === 'source-backed' ? -1 : 1;
  });

  return {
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
      mappedWorldbookCount: reviewableWorldbooks.length - unmappedWorldbooks.length,
      mappedRegexCount: source.data.extensions.regex_scripts.length - unmappedRegex.length,
      unmappedWorldbooks,
      unmappedRegex,
    },
  };
}

function resolveCoveredSourcePlan(
  source: z.infer<typeof cardSourceJsonSchema>,
  plan: ResolvableSourcePlan,
) {
  const resolved = resolveSourcePlan(source, plan);
  if (
    resolved.coverage.unmappedWorldbooks.length > 0
    || resolved.coverage.unmappedRegex.length > 0
  ) {
    throw new CardManifestSourceCoverageError(resolved.coverage);
  }
  const contentVersion = lowestWorkshopEntryContentVersion(resolved.entries.map((entry) => ({ type: entry.kind })));
  return { ...resolved, contentVersion };
}

/**
 * Generates a publishable v1 manifest only when every non-placeholder
 * Worldbook entry and every source Regex has one reviewed mapping. Only the
 * shipped v1 cores are built this way, reproducing their published bytes.
 */
export function buildCardManifestFromSource(
  sourceInput: unknown,
  planInput: unknown,
): CardManifestEnvelopeV1 {
  return buildCardManifestFromParsedSource(cardSourceJsonSchema.parse(sourceInput), planInput);
}

export function buildCardManifestFromParsedSource(
  source: z.infer<typeof cardSourceJsonSchema>,
  planInput: unknown,
): CardManifestEnvelopeV1 {
  const plan = cardManifestSourcePlanSchema.parse(planInput);
  const resolved = resolveCoveredSourcePlan(source, { ...plan, groupings: plan.components });
  const manifest = cardManifestCodec.encode({
    ...(resolved.contentVersion === 1 ? {} : { contentVersion: resolved.contentVersion }),
    coreVersion: resolved.coreVersion,
    source: resolved.source,
    components: [...plan.components],
    entries: [...resolved.entries],
  });
  validateDecodedCardManifestCatalogIntegrity(manifest.data);
  return manifest;
}

/**
 * Generates a single-core v2 manifest under the same coverage rule: every
 * entry is source-backed and belongs to the core, and Entry Groups list
 * them for browsing. It has no components and no generated entries.
 */
export function buildCardManifestV2FromSource(
  sourceInput: unknown,
  planInput: unknown,
): CardManifestEnvelopeV2 {
  return buildCardManifestV2FromParsedSource(cardSourceJsonSchema.parse(sourceInput), planInput);
}

export function buildCardManifestV2FromParsedSource(
  source: z.infer<typeof cardSourceJsonSchema>,
  planInput: unknown,
): CardManifestEnvelopeV2 {
  const plan = cardManifestSourcePlanSchemaV2.parse(planInput);
  const resolved = resolveCoveredSourcePlan(source, { ...plan, groupings: plan.entryGroups });
  const manifest = cardManifestEnvelopeSchemaV2.parse({
    schemaVersion: CARD_MANIFEST_CURRENT_SCHEMA_VERSION,
    data: {
      coreVersion: resolved.coreVersion,
      source: resolved.source,
      ...(resolved.contentVersion === 1 ? {} : { contentVersion: resolved.contentVersion }),
      entries: [...resolved.entries],
      entryGroups: [...plan.entryGroups],
    },
  });
  validateDecodedCardManifestCoreIntegrity(manifest.data);
  return manifest;
}
