import {
  type WorkshopTavernEnvironmentV1,
  type WorkshopTavernExternalRegexV1,
  type WorkshopTavernCapturedInstallationSummaryV1,
  type WorkshopTavernCapturedComponentSelectionV1,
  type WorkshopTavernObservableEntryV2,
  type WorkshopTavernObservedRegexV1,
  type WorkshopTavernRegexExecutionV1,
  type WorkshopTavernSnapshotV1,
  type WorkshopTavernSnapshotV3,
  type WorkshopTavernSnapshotCoverageV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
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

export const localWorldbookSourceEnabledSchema = z.object({
  enabled: z.boolean(),
});

export const localRegexSourceLocatorSchema = z.object({
  id: lowercaseUuidV4Schema,
  scriptName: z.string(),
});

export const localRegexSourceEnabledSchema = z.object({
  disabled: z.boolean(),
});

export const localCardSourceProjectionSchema = z.object({
  data: z.object({
    name: z.string(),
    character_book: z.object({
      entries: z.array(z.unknown()),
    }),
    extensions: z.object({
      regex_scripts: z.array(z.unknown()),
    }),
  }),
});

export const localEntryDiagnosticCodes = [
  'LOCAL_WORLDBOOK_LOCATOR_INVALID',
  'LOCAL_WORLDBOOK_ENABLED_INVALID',
  'LOCAL_REGEX_LOCATOR_INVALID',
  'LOCAL_REGEX_ENABLED_INVALID',
] as const;

export type LocalEntryDiagnosticCode = typeof localEntryDiagnosticCodes[number];

export type LocalEntryDiagnostic = Readonly<{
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

export type LocalCardProjectionV1 = Readonly<{
  cardName: string;
  worldbooks: readonly LocalWorldbookProjectionV1[];
  regexes: readonly LocalRegexProjectionV1[];
}>;

export type LocalSnapshotResourceUsageV1 =
  Pick<LocalJsonResourceUsage, 'utf8Bytes'>
  // Only file inputs inspect arbitrary JSON depth, nodes, and string sizes.
  & Partial<Omit<LocalJsonResourceUsage, 'utf8Bytes'>>
  & Readonly<{
    worldbookEntries: number;
    regexEntries: number;
    localEntries: number;
  }>;

export type LocalSnapshotEnvironmentV1 = Readonly<{
  runtime: WorkshopTavernEnvironmentV1['runtime'];
  extensions: readonly WorkshopTavernEnvironmentV1['extensions'][number][];
  /** Null when the source cannot prove the current Tavern execution gates. */
  regexExecution: WorkshopTavernRegexExecutionV1 | null;
}>;

export type LocalExternalRegexV1 = Readonly<{
  scope: WorkshopTavernExternalRegexV1['scope'];
  regex: WorkshopTavernObservedRegexV1;
  effectiveEnabled: boolean | null;
}>;

export type LocalRegexExecutionScopeV1 = 'character' | 'global' | 'preset';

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

export type LocalSnapshotV1 = Readonly<{
  format: 'sillytavern-character-card-json' | 'workshop-tavern-snapshot';
  coverage: WorkshopTavernSnapshotCoverageV1;
  environment: LocalSnapshotEnvironmentV1;
  externalRegexes: readonly LocalExternalRegexV1[];
  raw: LocalJsonObject;
  projection: LocalCardProjectionV1;
  resourceUsage: LocalSnapshotResourceUsageV1;
  tavern: Readonly<{
    snapshotId: string;
    installation: WorkshopTavernCapturedInstallationSummaryV1 | null;
    componentSelection: WorkshopTavernCapturedComponentSelectionV1 | null;
    diagnostics: readonly WorkshopTavernSnapshotV3['diagnostics'][number][];
    worldbookSources: readonly Readonly<{
      sourceId: string;
      source: 'primary' | 'managed-additional';
      managed: WorkshopTavernSnapshotV1['worldbookEntries'][number]['managed'];
    }>[];
    regexSources: readonly Readonly<{
      sourceId: string;
      managed?: WorkshopTavernSnapshotV1['regexes'][number]['managed'];
    }>[];
  }> | null;
}>;

export const LOCAL_FILE_SNAPSHOT_COVERAGE_V1 =
  Object.freeze<WorkshopTavernSnapshotCoverageV1>({
    primaryWorldbook: true,
    managedWorldbooks: false,
    characterRegexes: true,
    globalRegexes: false,
    presetRegexes: false,
    runtime: false,
    extensions: false,
    regexExecution: false,
  });

export function isLocalSnapshotCoverageComplete(
  coverage: WorkshopTavernSnapshotCoverageV1,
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
  const enabledResult = localRegexSourceEnabledSchema.safeParse(entry);
  const diagnostics: LocalEntryDiagnostic[] = [];
  if (!locatorResult.success) {
    diagnostics.push(Object.freeze({ code: 'LOCAL_REGEX_LOCATOR_INVALID' }));
  }
  if (!enabledResult.success) {
    diagnostics.push(Object.freeze({ code: 'LOCAL_REGEX_ENABLED_INVALID' }));
  }
  const enabled = enabledResult.success ? !enabledResult.data.disabled : null;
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

function createSnapshot(document: BoundedLocalJsonDocument): LocalSnapshotV1 {
  const counts = countVisibleEntries(document.value);
  const localEntries = counts.worldbookEntries + counts.regexEntries;
  const entryLimit = LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1.localEntries;
  if (localEntries > entryLimit) {
    throw new LocalSnapshotDecodeError(
      'LOCAL_SNAPSHOT_ENTRY_LIMIT_EXCEEDED',
      'Local snapshot exceeds the combined Worldbook and Regex entry limit',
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
    result.data.data.character_book.entries.map(projectWorldbookEntry),
  );
  const regexes = Object.freeze(
    result.data.data.extensions.regex_scripts.map(projectRegexEntry),
  );
  const projection: LocalCardProjectionV1 = Object.freeze({
    cardName: result.data.data.name,
    worldbooks,
    regexes,
  });
  const resourceUsage: LocalSnapshotResourceUsageV1 = Object.freeze({
    ...document.resourceUsage,
    ...counts,
    localEntries,
  });

  return Object.freeze({
    format: 'sillytavern-character-card-json',
    coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
    environment: Object.freeze({
      runtime: null,
      extensions: [],
      regexExecution: null,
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
