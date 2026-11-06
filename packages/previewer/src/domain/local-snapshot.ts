import {
  workshopTavernRegexEnabledFromDisabled,
  type WorkshopTavernEnvironmentV1,
  type WorkshopTavernExternalRegexV1,
  type WorkshopTavernCapturedInstallationSummaryV2,
  type WorkshopTavernCapturedComponentSelectionV1,
  type WorkshopTavernObservableEntryV2,
  type WorkshopTavernRegexExecutionV1,
  type WorkshopTavernScriptExecutionV1,
  type WorkshopTavernSnapshotV1,
  type WorkshopTavernSnapshotV4,
  type WorkshopTavernSnapshotCoverageV2,
  type WorkshopTavernSnapshotUnusableItemV1,
} from '@daoyuan/domain/tavern';
import {
  inspectTavernHelperScriptTreesV1,
  readTavernHelperCharacterScriptCollectionV1,
  type WorkshopTavernObservedScriptV1,
  type TavernHelperUnusableScriptV1,
} from '@daoyuan/domain/tavern/helper-script';
import { z } from 'zod';

import {
  decodeBoundedLocalJsonBytes,
  readBoundedLocalJsonFile,
  type BoundedLocalJsonDocument,
  type BrowserJsonFile,
  type LocalJsonObject,
  type LocalJsonResourceUsage,
} from './bounded-json';
import { LocalSnapshotDecodeError } from './errors';
import { LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1 } from './limits';

const lowercaseUuidV4Schema = z.uuidv4().refine(
  (value) => value === value.toLowerCase(),
  { message: 'Regex ID must be a lowercase UUIDv4' },
);

export const localWorldbookSourceLocatorSchema = z.object({
  id: z.number().int().nonnegative(),
  comment: z.string(),
});

const localWorldbookSourceEnabledSchema = z.object({
  enabled: z.boolean(),
});

export const localRegexSourceLocatorSchema = z.object({
  id: lowercaseUuidV4Schema,
  scriptName: z.string(),
});

const localCardSourceProjectionSchema = z.object({
  data: z.object({
    name: z.string(),
    // SillyTavern omits both from a character that has none.
    character_book: z.object({
      entries: z.array(z.unknown()),
    }).optional(),
    extensions: z.object({
      regex_scripts: z.array(z.unknown()).optional(),
    }).optional(),
  }),
});

type LocalEntryDiagnosticCode =
  | 'LOCAL_WORLDBOOK_LOCATOR_INVALID'
  | 'LOCAL_WORLDBOOK_ENABLED_INVALID'
  | 'LOCAL_REGEX_LOCATOR_INVALID'
  | 'LOCAL_REGEX_ENABLED_INVALID';

type LocalEntryDiagnostic = Readonly<{
  code: LocalEntryDiagnosticCode;
}>;

export type LocalEntryContentIdentityV1 =
  | Readonly<{
    kind: 'source-record';
    value: unknown;
  }>
  | Readonly<{
    kind: 'tavern-observable';
    value: WorkshopTavernObservableEntryV2;
  }>;

export type LocalWorldbookProjectionV1 = Readonly<{
  kind: 'worldbook';
  sourceIndex: number;
  locator: Readonly<{
    sourceId: number;
    sourceName: string;
  }> | null;
  enabled: boolean | null;
  contentIdentity: LocalEntryContentIdentityV1;
  diagnostics: readonly LocalEntryDiagnostic[];
}>;

export type LocalRegexProjectionV1 = Readonly<{
  kind: 'regex';
  sourceIndex: number;
  locator: Readonly<{
    sourceId: string;
    sourceName: string;
  }> | null;
  enabled: boolean | null;
  /** Raw entry switch combined with every host execution gate. */
  effectiveEnabled: boolean | null;
  contentIdentity: LocalEntryContentIdentityV1;
  diagnostics: readonly LocalEntryDiagnostic[];
}>;

/**
 * One top-level character script as Tavern Helper loads it. A card file and a
 * Tavern capture of the same collection project identical values, because
 * both read it through the same native observation; a script carries no
 * marker, so only a captured Ledger can make it a managed entry.
 */
export type LocalScriptProjectionV1 = Readonly<{
  kind: 'script';
  /** Position among the character's top-level scripts. */
  sourceIndex: number;
  locator: Readonly<{
    sourceId: string;
    sourceName: string;
  }>;
  enabled: boolean;
  /** The script switch combined with Helper's character master switch. */
  effectiveEnabled: boolean | null;
  contentIdentity: Readonly<{
    kind: 'source-record';
    value: WorkshopTavernObservedScriptV1;
  }>;
}>;

export type LocalCardProjectionV1 = Readonly<{
  cardName: string;
  worldbooks: readonly LocalWorldbookProjectionV1[];
  regexes: readonly LocalRegexProjectionV1[];
  scripts: readonly LocalScriptProjectionV1[];
}>;

type LocalSnapshotResourceUsageV1 =
  Pick<LocalJsonResourceUsage, 'utf8Bytes'>
  // Only file inputs inspect arbitrary JSON depth, nodes, and string sizes.
  & Partial<Omit<LocalJsonResourceUsage, 'utf8Bytes'>>
  & Readonly<{
    worldbookEntries: number;
    regexEntries: number;
    scriptEntries: number;
    localEntries: number;
  }>;

type LocalSnapshotEnvironmentV1 = Readonly<{
  runtime: WorkshopTavernEnvironmentV1['runtime'];
  extensions: readonly WorkshopTavernEnvironmentV1['extensions'][number][];
  /** Null when the source cannot prove the current Tavern execution gates. */
  regexExecution: WorkshopTavernRegexExecutionV1 | null;
  /** Null when the source cannot prove Helper's character master switch. */
  scriptExecution: WorkshopTavernScriptExecutionV1 | null;
}>;

/** The host gates that decide whether an enabled entry actually runs. */
export type LocalExecutionGatesV1 = Pick<
  LocalSnapshotEnvironmentV1,
  'regexExecution' | 'scriptExecution'
>;

/**
 * A stored global or preset Regex, reduced to what an ID conflict needs: a
 * usable one or an unusable item the capture accounted for.
 */
export type LocalExternalRegexV1 = Readonly<{
  scope: WorkshopTavernExternalRegexV1['scope'];
  /** 1-based position in the host collection. */
  position: number;
  /** Null when an unusable item's stored ID is not a readable identifier. */
  id: string | null;
  name: string | null;
  effectiveEnabled: boolean | null;
}>;

/**
 * The host position of each captured item of one collection, in captured
 * order: captured items fill the positions its unusable items leave free.
 */
export function capturedHostPositionsV1(
  capturedCount: number,
  unusableItems: readonly WorkshopTavernSnapshotUnusableItemV1[],
  scope: WorkshopTavernSnapshotUnusableItemV1['scope'],
): readonly number[] {
  const taken = new Set(unusableItems.flatMap((item) => (
    item.scope === scope ? [item.position] : []
  )));
  const positions: number[] = [];
  for (let position = 1; positions.length < capturedCount; position += 1) {
    if (!taken.has(position)) positions.push(position);
  }
  return Object.freeze(positions);
}

type LocalRegexExecutionScopeV1 = 'character' | 'global' | 'preset';

/** Resolves a raw Regex entry switch against the complete execution gate. */
export function resolveLocalRegexEffectiveEnabledV1(
  enabled: boolean | null,
  scope: LocalRegexExecutionScopeV1,
  execution: WorkshopTavernRegexExecutionV1 | null,
): boolean | null {
  if (enabled === false) return false;
  if (enabled === null || execution === null) return null;
  if (!execution.extensionEnabled) return false;
  if (scope === 'global') return true;
  if (scope === 'character') return execution.characterAllowed;
  return execution.activePreset?.allowed ?? false;
}

/**
 * Whether an enabled character script runs: Helper starts character scripts
 * only while the character's master switch is on.
 */
export function resolveLocalScriptEffectiveEnabledV1(
  enabled: boolean | null,
  execution: WorkshopTavernScriptExecutionV1 | null,
): boolean | null {
  if (enabled === false) return false;
  if (enabled === null || execution === null) return null;
  return execution.characterEnabled;
}

/** Resolves an entry switch against the host gate of the entry's kind. */
export function resolveLocalEntryEffectiveEnabledV1(
  kind: string,
  enabled: boolean | null,
  execution: LocalExecutionGatesV1,
): boolean | null {
  if (kind === 'regex') {
    return resolveLocalRegexEffectiveEnabledV1(enabled, 'character', execution.regexExecution);
  }
  if (kind === 'script') {
    return resolveLocalScriptEffectiveEnabledV1(enabled, execution.scriptExecution);
  }
  return enabled;
}

export type LocalSnapshotV1 = Readonly<{
  /** Per-item failures also exist for local card files, whose raw input is retained. */
  scriptIssues?: readonly TavernHelperUnusableScriptV1[];
  format: 'sillytavern-character-card-json' | 'workshop-tavern-snapshot';
  coverage: WorkshopTavernSnapshotCoverageV2;
  environment: LocalSnapshotEnvironmentV1;
  externalRegexes: readonly LocalExternalRegexV1[];
  raw: LocalJsonObject;
  projection: LocalCardProjectionV1;
  resourceUsage: LocalSnapshotResourceUsageV1;
  tavern: Readonly<{
    snapshotId: string;
    installation: WorkshopTavernCapturedInstallationSummaryV2 | null;
    componentSelection: WorkshopTavernCapturedComponentSelectionV1 | null;
    diagnostics: readonly WorkshopTavernSnapshotV4['diagnostics'][number][];
    /** Every stored item of a covered collection the capture could not use. */
    unusableItems: readonly WorkshopTavernSnapshotUnusableItemV1[];
    worldbookSources: readonly Readonly<{
      sourceId: string;
      source: 'primary' | 'managed-additional';
      managed: WorkshopTavernSnapshotV1['worldbookEntries'][number]['managed'];
    }>[];
    regexSources: readonly Readonly<{
      sourceId: string;
      managed?: WorkshopTavernSnapshotV1['regexes'][number]['managed'];
    }>[];
    scriptSources: readonly Readonly<{
      sourceId: string;
      managed: WorkshopTavernSnapshotV4['scripts'][number]['managed'];
    }>[];
  }> | null;
}>;

/** A partial observation proves the scripts it holds, not absence of the rest. */
export function hasIncompleteCharacterScriptObservationV1(snapshot: LocalSnapshotV1): boolean {
  return !snapshot.coverage.characterScripts || (snapshot.scriptIssues?.length ?? 0) > 0
    || (snapshot.tavern?.diagnostics.some(({ code }) => code === 'third-party-scripts-unreadable') ?? false);
}

/** A card file holds its whole script collection unless Helper could not read it. */
export const LOCAL_FILE_SNAPSHOT_COVERAGE_V1 =
  Object.freeze<WorkshopTavernSnapshotCoverageV2>({
    primaryWorldbook: true,
    managedWorldbooks: false,
    characterRegexes: true,
    globalRegexes: false,
    presetRegexes: false,
    runtime: false,
    extensions: false,
    regexExecution: false,
    characterScripts: true,
    scriptExecution: false,
  });

export function isLocalSnapshotCoverageComplete(
  coverage: WorkshopTavernSnapshotCoverageV2,
): boolean {
  return coverage.primaryWorldbook
    && coverage.managedWorldbooks
    && coverage.characterRegexes
    && coverage.globalRegexes
    && coverage.presetRegexes
    && coverage.regexExecution;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isLocalJsonObject(value: unknown): value is LocalJsonObject {
  return isRecord(value);
}

function countVisibleEntries(value: unknown): Readonly<{
  worldbookEntries: number;
  regexEntries: number;
}> {
  if (!isRecord(value) || !isRecord(value.data)) {
    return { worldbookEntries: 0, regexEntries: 0 };
  }
  const data = value.data;
  const characterBook = isRecord(data.character_book) ? data.character_book : undefined;
  const extensions = isRecord(data.extensions) ? data.extensions : undefined;
  return {
    worldbookEntries: Array.isArray(characterBook?.entries)
      ? characterBook.entries.length
      : 0,
    regexEntries: Array.isArray(extensions?.regex_scripts)
      ? extensions.regex_scripts.length
      : 0,
  };
}

function freezeJsonTree(root: LocalJsonObject): LocalJsonObject {
  const pending: object[] = [root];
  while (pending.length > 0) {
    const current = pending.pop();
    if (current === undefined || Object.isFrozen(current)) continue;
    for (const value of Object.values(
      current as Readonly<Record<string, unknown>>,
    )) {
      if (typeof value === 'object' && value !== null) pending.push(value);
    }
    Object.freeze(current);
  }
  return root;
}

function projectWorldbookEntry(
  entry: unknown,
  sourceIndex: number,
): LocalWorldbookProjectionV1 {
  const locatorResult = localWorldbookSourceLocatorSchema.safeParse(entry);
  const enabledResult = localWorldbookSourceEnabledSchema.safeParse(entry);
  const diagnostics: LocalEntryDiagnostic[] = [];
  if (!locatorResult.success) {
    diagnostics.push(Object.freeze({ code: 'LOCAL_WORLDBOOK_LOCATOR_INVALID' }));
  }
  if (!enabledResult.success) {
    diagnostics.push(Object.freeze({ code: 'LOCAL_WORLDBOOK_ENABLED_INVALID' }));
  }
  return Object.freeze({
    kind: 'worldbook',
    sourceIndex,
    locator: locatorResult.success
      ? Object.freeze({
        sourceId: locatorResult.data.id,
        sourceName: locatorResult.data.comment,
      })
      : null,
    enabled: enabledResult.success ? enabledResult.data.enabled : null,
    contentIdentity: Object.freeze({
      kind: 'source-record' as const,
      value: entry,
    }),
    diagnostics: Object.freeze(diagnostics),
  });
}

function projectRegexEntry(
  entry: unknown,
  sourceIndex: number,
): LocalRegexProjectionV1 {
  const locatorResult = localRegexSourceLocatorSchema.safeParse(entry);
  // A card stores the Regex record SillyTavern reads, so its switch reads the same way.
  const enabled = isRecord(entry) ? workshopTavernRegexEnabledFromDisabled(entry.disabled) : null;
  const diagnostics: LocalEntryDiagnostic[] = [];
  if (!locatorResult.success) {
    diagnostics.push(Object.freeze({ code: 'LOCAL_REGEX_LOCATOR_INVALID' }));
  }
  if (enabled === null) {
    diagnostics.push(Object.freeze({ code: 'LOCAL_REGEX_ENABLED_INVALID' }));
  }
  return Object.freeze({
    kind: 'regex',
    sourceIndex,
    locator: locatorResult.success
      ? Object.freeze({
        sourceId: locatorResult.data.id,
        sourceName: locatorResult.data.scriptName,
      })
      : null,
    enabled,
    effectiveEnabled: resolveLocalRegexEffectiveEnabledV1(
      enabled,
      'character',
      null,
    ),
    contentIdentity: Object.freeze({
      kind: 'source-record' as const,
      value: entry,
    }),
    diagnostics: Object.freeze(diagnostics),
  });
}

/** Projects scripts already parsed by the card or Tavern snapshot boundary. */
export function projectLocalCharacterScriptsV1(
  scripts: readonly WorkshopTavernObservedScriptV1[],
  execution: WorkshopTavernScriptExecutionV1 | null,
): readonly LocalScriptProjectionV1[] {
  return Object.freeze(scripts.map((script, sourceIndex): LocalScriptProjectionV1 => Object.freeze({
    kind: 'script',
    sourceIndex,
    locator: Object.freeze({ sourceId: script.id, sourceName: script.name }),
    enabled: script.enabled,
    effectiveEnabled: resolveLocalScriptEffectiveEnabledV1(script.enabled, execution),
    contentIdentity: Object.freeze({ kind: 'source-record', value: script }),
  })));
}

function readCardScriptTrees(value: unknown): unknown {
  if (!isRecord(value) || !isRecord(value.data)) return [];
  return readTavernHelperCharacterScriptCollectionV1(value.data.extensions);
}

function createSnapshot(document: BoundedLocalJsonDocument): LocalSnapshotV1 {
  const counts = countVisibleEntries(document.value);
  const report = inspectTavernHelperScriptTreesV1(readCardScriptTrees(document.value));
  const scripts = projectLocalCharacterScriptsV1(
    report?.trees.flatMap(item => item.kind === 'script' ? [item.script] : []) ?? [], null,
  );
  const scriptEntries = scripts.length + (report?.unusableItems.length ?? 0);
  const localEntries = counts.worldbookEntries + counts.regexEntries + scriptEntries;
  const entryLimit = LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1.localEntries;
  if (localEntries > entryLimit) {
    throw new LocalSnapshotDecodeError(
      'LOCAL_SNAPSHOT_ENTRY_LIMIT_EXCEEDED',
      'Local snapshot exceeds the combined Worldbook, Regex and script entry limit',
      {
        resourceViolation: {
          resource: 'local-entries',
          limit: entryLimit,
          actual: localEntries,
          stage: 'json-structure',
        },
      },
    );
  }

  const result = localCardSourceProjectionSchema.safeParse(document.value);
  if (!result.success || !isLocalJsonObject(document.value)) {
    throw new LocalSnapshotDecodeError(
      'LOCAL_SNAPSHOT_CARD_INVALID',
      'Local snapshot does not match the supported SillyTavern character-card shape',
      result.success ? undefined : { cause: result.error },
    );
  }

  const worldbooks = Object.freeze(
    (result.data.data.character_book?.entries ?? []).map(projectWorldbookEntry),
  );
  const regexes = Object.freeze(
    (result.data.data.extensions?.regex_scripts ?? []).map(projectRegexEntry),
  );
  const projection: LocalCardProjectionV1 = Object.freeze({
    cardName: result.data.data.name,
    worldbooks,
    regexes,
    scripts,
  });
  const resourceUsage: LocalSnapshotResourceUsageV1 = Object.freeze({
    ...document.resourceUsage,
    ...counts,
    scriptEntries,
    localEntries,
  });

  return Object.freeze({
    scriptIssues: report?.unusableItems ?? [],
    format: 'sillytavern-character-card-json',
    coverage: report === null
      ? Object.freeze({ ...LOCAL_FILE_SNAPSHOT_COVERAGE_V1, characterScripts: false })
      : LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
    environment: Object.freeze({
      runtime: null,
      extensions: [],
      regexExecution: null,
      scriptExecution: null,
    }),
    externalRegexes: [],
    raw: freezeJsonTree(document.value),
    projection,
    resourceUsage,
    tavern: null,
  });
}

export function decodeLocalSnapshotBytes(bytes: Uint8Array): LocalSnapshotV1 {
  return createSnapshot(decodeBoundedLocalJsonBytes(bytes));
}

export async function decodeLocalSnapshotFile(
  file: BrowserJsonFile,
): Promise<LocalSnapshotV1> {
  return createSnapshot(await readBoundedLocalJsonFile(file));
}
