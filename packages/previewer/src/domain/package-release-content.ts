import { workshopScriptContent } from '@daoyuan/domain/tavern/helper-script';
import { canonicalizeJson, canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { workshopContentNameSchema } from '@daoyuan/domain/dymod/content-text';
import type {
  WorkshopTavernObservedRegexV1,
  WorkshopTavernObservedWorldbookEntryV2,
} from '@daoyuan/domain/tavern';
import {
  indexWorkshopTavernMarkers,
} from '@daoyuan/rules/tavern-apply';
import { z } from 'zod';

import { entryIdSchema, packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  installableWorkshopEntryKindSchemaAt,
  type WorkshopControlledBody,
} from '@daoyuan/domain/entry-content';
import { workshopEntryLabel } from '@daoyuan/domain/entry-content/facts';

import { deepFreezeLocalPreviewValue } from './deep-freeze';
import { tavernCompatibilityRecord } from './tavern-local-snapshot';
import {
  capturedInstallationIndex,
  installedEntrySourceKindV1,
  type InstalledPackageMarkerSourceV1,
  type InstalledPackageReleaseRecognitionV1,
} from './installed-package-recognition';
import {
  isLocalJsonObject,
  isRecord,
  type LocalJsonObject,
  type LocalJsonValue,
} from './bounded-json';
import type { LocalSnapshotV1 } from './local-snapshot';
import { previewReleaseEntries, type HydratedReleaseDocumentV1 } from './release-document-closure';
import {
  type LocalPreviewInstallableAddedEntryV1,
} from './release-entries';
import {
  projectWorkshopTavernObservableToCompatibilityContentV1,
} from './tavern-content-compatibility';
import {
  previewerEntryKind,
  previewerEntrySource,
  projectControlledFields,
  type PreviewerContentField,
  packageContentFieldIds,
} from './kinds';
import {
  canRestoreObservedContent,
  matchesInstalledContent,
  type InstalledContentComparison,
} from './installed-content';

// Package content is installation content: only the physical entries the
// host installs, which a release adds.
type ReleaseDocumentEntry = LocalPreviewInstallableAddedEntryV1;

type ControlledContent = WorkshopControlledBody<ReleaseDocumentEntry['type']>;

type LocalPreviewPackageBodyModeV1 = 'preserve-current' | 'restore-signed';

const localPreviewPackageContentStatuses = [
  'exact',
  'modified-package-content',
  'unverified',
] as const;

type LocalPreviewPackageContentStatusV1 =
  typeof localPreviewPackageContentStatuses[number];

const localPreviewPackageContentDiagnosticCodes = [
  'PACKAGE_RELEASE_ENTRY_CONTENT_MODIFIED',
  'PACKAGE_RELEASE_ENTRY_CONTENT_UNVERIFIED',
] as const;

type LocalPreviewPackageContentDiagnosticV1 = z.output<typeof packageContentDiagnosticSchemaV1>;

type LocatedPackageEntryContentV1 = Readonly<{
  source: InstalledPackageMarkerSourceV1;
  raw: LocalJsonObject;
  enabled: boolean | null;
  normalizedContent: ControlledContent | null;
  /** Runtime-only values are restorable and visible in detail without marking a script edited. */
  contentStatus: InstalledContentComparison;
}>;

type UnlocatedPackageEntryContentV1 = Readonly<{
  source: null;
  raw: null;
  enabled: null;
  normalizedContent: null;
  contentStatus: 'unverified';
}>;

type PackageEntryContentSnapshotV1 =
  | LocatedPackageEntryContentV1
  | UnlocatedPackageEntryContentV1;

/**
 * Worker-owned state. `raw` intentionally retains the private local entry and
 * must never be used as a React view model; use the bounded detail projection
 * below at the presentation boundary.
 */
type LocalPreviewPackageContentEntryStateV1 = Readonly<{
  entryId: string;
  kind: ReleaseDocumentEntry['type'];
  /** The release entry's Workshop label. */
  title: string;
  defaultEnabled: boolean;
  originalContent: ControlledContent;
  actual: PackageEntryContentSnapshotV1;
  proposed: PackageEntryContentSnapshotV1;
  proposedBodyMode: LocalPreviewPackageBodyModeV1;
}>;

export type LocalPreviewPackageContentStateV1 = Readonly<{
  packageId: string;
  version: string;
  availability: 'available' | 'yanked';
  entries: readonly LocalPreviewPackageContentEntryStateV1[];
}>;

export { workshopTavernReleaseCoordinateKeyV1 as localPreviewPackageContentKeyV1 } from '@daoyuan/domain/tavern';

type LocalPreviewPackageBodyIntentProjectionV1 = Readonly<{
  packageId: string;
  version: string;
  entries: readonly Readonly<{
    entryId: string;
    kind: ReleaseDocumentEntry['type'];
    body: Readonly<{ mode: LocalPreviewPackageBodyModeV1 }>;
  }>[];
}>;

const packageContentDiagnosticSchemaV1 = z.object({
  code: z.enum(localPreviewPackageContentDiagnosticCodes),
  effect: z.enum(['warning', 'blocking']),
});

const packageContentInventoryEntrySchemaV1 = z.object({
  detailId: entryIdSchema,
  entryId: entryIdSchema,
  kind: installableWorkshopEntryKindSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
  /** Entry display title: the release entry's Workshop label (workshopEntryLabel); may be empty. */
  title: workshopContentNameSchema,
  actualContentStatus: z.enum(localPreviewPackageContentStatuses),
  proposedContentStatus: z.enum(localPreviewPackageContentStatuses),
  contentChangedFromActual: z.boolean(),
  actualEnabled: z.boolean().nullable(),
  proposedEnabled: z.boolean().nullable(),
  defaultEnabled: z.boolean(),
  switchChangedFromActual: z.boolean(),
  diagnostics: z.array(packageContentDiagnosticSchemaV1).max(1),
});

export type LocalPreviewPackageContentInventoryV1 = Readonly<{
  schemaVersion: 1;
  packageId: string;
  version: string;
  availability: LocalPreviewPackageContentStateV1['availability'];
  entries: readonly ReturnType<typeof projectInventoryEntry>[];
}>;

export const LOCAL_PREVIEW_PACKAGE_CONTENT_DETAIL_LIMITS_V1 = Object.freeze({
  fields: 10,
  fieldPreviewUtf8Bytes: 384,
  totalPreviewUtf8Bytes: 12 * 1_024,
});

const fieldPreviewSchemaV1 = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('value'),
    preview: z.string().max(
      LOCAL_PREVIEW_PACKAGE_CONTENT_DETAIL_LIMITS_V1.fieldPreviewUtf8Bytes,
    ),
    utf8Bytes: z.number().int().nonnegative().max(
      LOCAL_PREVIEW_PACKAGE_CONTENT_DETAIL_LIMITS_V1.fieldPreviewUtf8Bytes,
    ),
    truncated: z.boolean(),
  }),
  z.object({ status: z.literal('missing') }),
  z.object({ status: z.literal('unavailable') }),
]);

const packageContentFieldIdSchema = z.enum(packageContentFieldIds);

/** One controlled field a restore changes, as text a line diff can show. */
export const localPreviewContentChangeSchema = z.object({
  fieldId: packageContentFieldIdSchema,
  before: z.string(),
  after: z.string(),
});
export type LocalPreviewContentChange = z.infer<typeof localPreviewContentChangeSchema>;

const packageContentFieldDetailSchemaV1 = z.object({
  fieldId: packageContentFieldIdSchema,
  label: z.string().min(1).max(64),
  actual: fieldPreviewSchemaV1,
  original: fieldPreviewSchemaV1,
  proposed: fieldPreviewSchemaV1,
  actualChangedFromOriginal: z.boolean().nullable(),
  proposedChangedFromOriginal: z.boolean().nullable(),
  proposedChangedFromActual: z.boolean().nullable(),
  truncated: z.boolean(),
});

export const localPreviewPackageContentEntryDetailSchemaV1 = z.object({
  schemaVersion: z.literal(1),
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  availability: z.enum(['available', 'yanked']),
  entry: packageContentInventoryEntrySchemaV1,
  fields: z.array(packageContentFieldDetailSchemaV1).max(
    LOCAL_PREVIEW_PACKAGE_CONTENT_DETAIL_LIMITS_V1.fields,
  ),
  truncated: z.boolean(),
  usage: z.object({
    fields: z.number().int().nonnegative().max(
      LOCAL_PREVIEW_PACKAGE_CONTENT_DETAIL_LIMITS_V1.fields,
    ),
    previewUtf8Bytes: z.number().int().nonnegative().max(
      LOCAL_PREVIEW_PACKAGE_CONTENT_DETAIL_LIMITS_V1.totalPreviewUtf8Bytes,
    ),
  }),
}).superRefine((detail, context) => {
  const fieldIds = detail.fields.map(({ fieldId }) => fieldId);
  if (new Set(fieldIds).size !== fieldIds.length) {
    context.addIssue({
      code: 'custom',
      path: ['fields'],
      message: 'Package content detail field IDs must be unique',
    });
  }
  if (detail.usage.fields !== detail.fields.length) {
    context.addIssue({
      code: 'custom',
      path: ['usage', 'fields'],
      message: 'Package content detail field usage must match the projection',
    });
  }
  const previewUtf8Bytes = detail.fields.reduce((total, field) => (
    total + [field.actual, field.original, field.proposed].reduce(
      (fieldTotal, preview) => fieldTotal + (
        preview.status === 'value' ? preview.utf8Bytes : 0
      ),
      0,
    )
  ), 0);
  if (detail.usage.previewUtf8Bytes !== previewUtf8Bytes) {
    context.addIssue({
      code: 'custom',
      path: ['usage', 'previewUtf8Bytes'],
      message: 'Package content detail byte usage must match the projection',
    });
  }
  const truncated = detail.fields.some((field) => field.truncated);
  if (detail.truncated !== truncated) {
    context.addIssue({
      code: 'custom',
      path: ['truncated'],
      message: 'Package content detail truncation flag must match its fields',
    });
  }
});

export type LocalPreviewPackageContentSelectedEntryDetailV1 = z.infer<
  typeof localPreviewPackageContentEntryDetailSchemaV1
>;

/** ID-only selector shared by Worker action and detail-query boundaries. */
export const localPreviewPackageContentEntrySelectionSchemaV1 = z.object({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  entryId: entryIdSchema,
});

export const packageContentOperationSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('restore-entry-original'), entryId: entryIdSchema }),
  z.object({ kind: z.literal('restore-package-original') }),
]);
export type LocalPreviewPackageContentOperationV1 = Readonly<z.infer<typeof packageContentOperationSchema>>;

type LocalPreviewPackageContentInvariantErrorCode =
  | 'RELEASE_IDENTITY_MISMATCH'
  | 'RELEASE_NOT_HYDRATABLE'
  | 'ENTRY_UNKNOWN'
  | 'ENTRY_UNAVAILABLE'
  | 'BODY_INTENT_INVALID'
  | 'SWITCH_IDENTITY_MISMATCH';

export class LocalPreviewPackageContentInvariantError extends Error {
  constructor(readonly code: LocalPreviewPackageContentInvariantErrorCode, options?: ErrorOptions) {
    super('Local preview package content invariant failed', options);
    this.name = 'LocalPreviewPackageContentInvariantError';
  }
}

function fail(code: LocalPreviewPackageContentInvariantErrorCode): never {
  throw new LocalPreviewPackageContentInvariantError(code);
}

function locateSource(
  snapshot: LocalSnapshotV1,
  claims: ReadonlyMap<string, InstalledPackageReleaseRecognitionV1['entries'][number]>,
  entryId: string,
  kind: ReleaseDocumentEntry['type'],
) {
  const claim = claims.get(entryId);
  const source = claim?.sources.length === 1 ? claim.sources[0] : undefined;
  if (!source || source.kind !== installedEntrySourceKindV1(kind)) return null;
  const projection = previewerEntrySource(source.kind).projections(snapshot)[source.sourceIndex];
  if (!projection) return null;
  const { contentIdentity } = projection;
  const raw = projection.kind === 'script' || contentIdentity.kind === 'tavern-observable'
    ? tavernCompatibilityRecord(projection)
    : contentIdentity.value;
  return isLocalJsonObject(raw) ? { source, raw, projection } : null;
}

function createEntryState(
  snapshot: LocalSnapshotV1,
  claims: ReadonlyMap<string, InstalledPackageReleaseRecognitionV1['entries'][number]>,
  entryId: string,
  definition: ReleaseDocumentEntry,
): LocalPreviewPackageContentEntryStateV1 {
  const kind = previewerEntryKind(definition.type);
  const source = kind.body(definition);
  // A kind without a Tavern identity is compared as the host loads it in both formats.
  const tavern = snapshot.format === 'workshop-tavern-snapshot' ? kind.tavern : undefined;
  const originalIdentity = tavern === undefined ? null : tavern.observable(source);
  const original = kind.controlled(tavern && originalIdentity
    ? tavern.schema.parse({ ...source, ...projectWorkshopTavernObservableToCompatibilityContentV1(originalIdentity) })
    : source);
  const located = locateSource(snapshot, claims, entryId, definition.type);
  const actual: PackageEntryContentSnapshotV1 = located === null
    ? { source: null, raw: null, enabled: null, normalizedContent: null, contentStatus: 'unverified' }
    : observeContent(located);
  return {
    entryId,
    kind: definition.type,
    title: workshopEntryLabel(definition),
    defaultEnabled: definition.defaultEnabled,
    originalContent: original,
    actual,
    proposed: actual,
    proposedBodyMode: 'preserve-current',
  };

  function observeContent({ source: locator, raw, projection }: NonNullable<typeof located>): LocatedPackageEntryContentV1 {
    const { contentIdentity, enabled } = projection;
    let normalizedContent: ControlledContent | null = null;
    if (projection.kind === 'script') {
      // Both the file reader and the Tavern codec already parsed the native script.
      normalizedContent = workshopScriptContent(projection.contentIdentity.value);
    } else {
      const fields = projectControlledFields(raw, original);
      if (isRecord(fields)) {
        const parsed = kind.tavern?.schema.safeParse({ ...source, ...fields });
        if (parsed?.success) normalizedContent = kind.controlled(parsed.data);
      }
    }
    // The compatibility body cannot express every observable Tavern behavior.
    const contentStatus = originalIdentity === null
      ? kind.compareContent(normalizedContent, original)
      : contentIdentity.kind === 'tavern-observable'
        ? kind.compareContent(contentIdentity.value, originalIdentity)
        : 'modified';
    return {
      source: locator, raw, enabled, normalizedContent, contentStatus,
    };
  }
}

/** Rebuild a single observation only when marker recovery or a diagnostic needs it. */
export function observedCharacterRegex(
  snapshot: LocalSnapshotV1,
  sourceIndex: number,
): WorkshopTavernObservedRegexV1 | null {
  const projection = snapshot.projection.regexes[sourceIndex];
  if (!projection?.locator || projection.enabled === null
    || projection.contentIdentity.kind !== 'tavern-observable'
    || projection.contentIdentity.value.kind !== 'regex') return null;
  return {
    id: projection.locator.sourceId,
    scriptName: projection.locator.sourceName,
    enabled: projection.enabled,
    ...projection.contentIdentity.value.content,
  };
}

/** The captured managed Worldbook entries, rebuilt from their projections. */
function observedManagedWorldbookEntries(
  snapshot: LocalSnapshotV1,
): readonly WorkshopTavernObservedWorldbookEntryV2[] {
  const sources = snapshot.tavern?.worldbookSources ?? [];
  return snapshot.projection.worldbooks.flatMap((
    { sourceIndex, locator, enabled, contentIdentity },
  ) => (
    sources[sourceIndex]?.source !== 'managed-additional'
    || locator === null
    || enabled === null
    || contentIdentity.kind !== 'tavern-observable'
    || contentIdentity.value.kind !== 'worldbook'
      ? []
      : [{
          uid: locator.sourceId,
          name: locator.sourceName,
          enabled,
          ...contentIdentity.value.content,
        }]
  ));
}

const observations = new WeakMap<LocalSnapshotV1, ReturnType<typeof indexWorkshopTavernMarkers>>();

/** Rebuild the host collections only for orphan marker recovery. */
export function localPreviewTavernObservationsV1(snapshot: LocalSnapshotV1) {
  const cached = observations.get(snapshot);
  if (cached) return cached;
  const markers = indexWorkshopTavernMarkers(
    snapshot.projection.regexes.flatMap((_, index) => observedCharacterRegex(snapshot, index) ?? []),
    observedManagedWorldbookEntries(snapshot),
  );
  observations.set(snapshot, markers);
  return markers;
}

/**
 * Creates the exact PackageRelease body workspace held inside the Worker.
 * Marker identity/title and enabled/disabled switches are excluded from body
 * equality, while unknown local fields are preserved but never controlled.
 */
export function createLocalPreviewPackageContentStateV1(input: Readonly<{
  snapshot: LocalSnapshotV1;
  recognition: InstalledPackageReleaseRecognitionV1;
  release: HydratedReleaseDocumentV1;
  /**
   * The expected content of this release's entries that installed or
   * proposed packages patch in place, by entry ID. Such an entry is compared
   * with, and restored to, that merged content rather than its signed body:
   * a valid combination of patches is never a local edit.
   */
  expectedContent?: ReadonlyMap<string, unknown>;
}>): LocalPreviewPackageContentStateV1 {
  if (
    input.recognition.status !== 'available'
    && input.recognition.status !== 'yanked'
  ) {
    fail('RELEASE_NOT_HYDRATABLE');
  }
  const document = input.release.document;
  if (
    input.recognition.packageId !== input.release.packageId
    || input.recognition.version !== input.release.version
    || input.recognition.status !== input.release.availability
    || document.package.id !== input.release.packageId
    || document.package.version !== input.release.version
  ) {
    fail('RELEASE_IDENTITY_MISMATCH');
  }

  const { claims, split } = capturedInstallationIndex(input.snapshot).physicalEntries(input.recognition);
  const entries = previewReleaseEntries(document).installable.map(([entryId, definition]) => {
    const entry = createEntryState(input.snapshot, claims, entryId, input.expectedContent?.has(entryId)
      ? { ...definition, content: input.expectedContent.get(entryId) } as ReleaseDocumentEntry
      : definition);
    return split.has(entryId) ? restoreEntryOriginal(entry) : entry;
  });
  return deepFreezeLocalPreviewValue({
    packageId: input.release.packageId,
    version: input.release.version,
    availability: input.release.availability,
    entries,
  });
}

function mergeControlledFields(
  current: LocalJsonValue | undefined,
  original: unknown,
): LocalJsonValue {
  if (!isRecord(original)) return original as LocalJsonValue;
  const merged: Record<string, LocalJsonValue> = isLocalJsonObject(current)
    ? { ...current }
    : {};
  for (const [key, value] of Object.entries(original)) {
    merged[key] = mergeControlledFields(merged[key], value);
  }
  return merged;
}

function restoreEntryOriginal(
  entry: LocalPreviewPackageContentEntryStateV1,
): LocalPreviewPackageContentEntryStateV1 {
  if (entry.proposed.raw === null) fail('ENTRY_UNAVAILABLE');
  if (entry.proposedBodyMode === 'restore-signed') return entry;
  // A kind compared whole takes every release field whole, script `data` included.
  const merged = previewerEntryKind(entry.kind).wholeFields
    ? { ...entry.proposed.raw, ...entry.originalContent } as LocalJsonValue
    : mergeControlledFields(
        entry.proposed.raw,
        entry.originalContent,
      );
  if (!isLocalJsonObject(merged)) fail('ENTRY_UNAVAILABLE');
  return {
    ...entry,
    proposedBodyMode: 'restore-signed',
    proposed: {
      ...entry.proposed,
      raw: merged,
      normalizedContent: entry.originalContent,
      contentStatus: 'exact',
    },
  };
}

/** Switches do not participate in any kind's controlled body or content identity. */
function synchronizeEntrySwitch(
  entry: LocalPreviewPackageContentEntryStateV1,
  enabled: boolean | null,
): LocalPreviewPackageContentEntryStateV1 {
  const { proposed } = entry;
  if (proposed.raw === null || proposed.enabled === enabled) return entry;
  if (enabled === null) fail('SWITCH_IDENTITY_MISMATCH');
  const { key, inverted } = previewerEntryKind(entry.kind).switchField;
  return {
    ...entry,
    proposed: {
      ...proposed,
      enabled,
      raw: { ...proposed.raw, [key]: inverted ? !enabled : enabled },
    },
  };
}

/**
 * Keeps this Worker-owned body workspace aligned with Proposal, which remains
 * the sole owner of switch actions. The input must be an exact entry-ID
 * permutation; partial or foreign package state fails closed.
 */
export function synchronizeLocalPreviewPackageContentSwitchesV1(
  state: LocalPreviewPackageContentStateV1,
  switches: readonly Readonly<{ entryId: string; enabled: boolean | null }>[],
): LocalPreviewPackageContentStateV1 {
  if (switches.length !== state.entries.length) fail('SWITCH_IDENTITY_MISMATCH');
  // Proposal and workspace normally have the same order. Only index a permutation.
  let byId: Map<string, boolean | null> | undefined;
  let entries: LocalPreviewPackageContentEntryStateV1[] | undefined;
  for (const [index, entry] of state.entries.entries()) {
    const item = switches[index]!;
    if (item.entryId !== entry.entryId && !byId) {
      byId = new Map(switches.map(({ entryId, enabled }) => [entryId, enabled]));
    }
    const enabled = byId ? byId.get(entry.entryId) : item.enabled;
    if (enabled === undefined) fail('SWITCH_IDENTITY_MISMATCH');
    const next = synchronizeEntrySwitch(entry, enabled);
    if (next !== entry) {
      entries ??= state.entries.slice();
      entries[index] = next;
    }
  }
  return entries ? deepFreezeLocalPreviewValue({ ...state, entries }) : state;
}

function installedContentStatus({ contentStatus }: PackageEntryContentSnapshotV1): LocalPreviewPackageContentStatusV1 {
  if (matchesInstalledContent(contentStatus)) return 'exact';
  return contentStatus === 'modified' ? 'modified-package-content' : contentStatus;
}

/** Applies one immutable, workspace-scoped content action. */
export function applyLocalPreviewPackageContentOperationV1(
  state: LocalPreviewPackageContentStateV1,
  operation: LocalPreviewPackageContentOperationV1,
): LocalPreviewPackageContentStateV1 {
  if (operation.kind === 'restore-package-original') {
    if (!state.entries.some(entry => canRestoreObservedContent(entry.proposed.contentStatus))) return state;
    return deepFreezeLocalPreviewValue({
      ...state,
      entries: state.entries.map((entry) => (
        canRestoreObservedContent(entry.proposed.contentStatus)
          ? restoreEntryOriginal(entry)
          : entry
      )),
    });
  }

  const index = state.entries.findIndex(({ entryId }) => entryId === operation.entryId);
  if (index < 0) fail('ENTRY_UNKNOWN');
  const entry = state.entries[index]!;
  const next = restoreEntryOriginal(entry);
  if (next === entry) return state;
  const entries = state.entries.slice();
  entries[index] = next;
  return deepFreezeLocalPreviewValue({ ...state, entries });
}

/**
 * The workspace is immutable. Capturing normalizes once, restoring takes the
 * signed fields, and switch edits retain that body. Only intent leaves the Worker.
 */
export function projectLocalPreviewPackageBodyIntentV1(
  state: LocalPreviewPackageContentStateV1,
): LocalPreviewPackageBodyIntentProjectionV1 {
  const entries: LocalPreviewPackageBodyIntentProjectionV1['entries'][number][] = [];
  for (const { entryId, kind, actual, proposed, proposedBodyMode, originalContent } of state.entries) {
    if (actual.source === null) continue;
    if (
      actual.normalizedContent === null
      || proposed.raw === null
      || proposed.normalizedContent !== (proposedBodyMode === 'preserve-current'
        ? actual.normalizedContent : originalContent)
    ) fail('BODY_INTENT_INVALID');
    entries.push({ entryId, kind, body: { mode: proposedBodyMode } });
  }
  return deepFreezeLocalPreviewValue({ packageId: state.packageId, version: state.version, entries });
}

const inventoryDiagnostics = deepFreezeLocalPreviewValue({
  exact: [],
  unverified: [{ code: 'PACKAGE_RELEASE_ENTRY_CONTENT_UNVERIFIED', effect: 'blocking' }],
  'modified-package-content': [{ code: 'PACKAGE_RELEASE_ENTRY_CONTENT_MODIFIED', effect: 'warning' }],
} satisfies Record<LocalPreviewPackageContentStatusV1, LocalPreviewPackageContentDiagnosticV1[]>);

function projectInventoryEntry(entry: LocalPreviewPackageContentEntryStateV1) {
  const actualContentStatus = installedContentStatus(entry.actual);
  return {
    detailId: entry.entryId,
    entryId: entry.entryId,
    kind: entry.kind,
    title: entry.title,
    actualContentStatus,
    proposedContentStatus: installedContentStatus(entry.proposed),
    canRestoreOriginal: canRestoreObservedContent(entry.proposed.contentStatus),
    contentChangedFromActual: entry.proposedBodyMode === 'restore-signed' && canRestoreObservedContent(entry.actual.contentStatus),
    actualEnabled: entry.actual.enabled,
    proposedEnabled: entry.proposed.enabled,
    defaultEnabled: entry.defaultEnabled,
    switchChangedFromActual: entry.actual.enabled !== entry.proposed.enabled,
    diagnostics: inventoryDiagnostics[actualContentStatus],
  };
}

/**
 * Bounded, privacy-safe inventory. It intentionally excludes raw records,
 * local source indexes, and content values; only the entry display label
 * (the release entry's Workshop label) is surfaced for presentation.
 */
export function projectLocalPreviewPackageContentInventoryV1(
  state: LocalPreviewPackageContentStateV1,
): LocalPreviewPackageContentInventoryV1 {
  return deepFreezeLocalPreviewValue({
    schemaVersion: 1 as const,
    packageId: state.packageId,
    version: state.version,
    availability: state.availability,
    entries: state.entries.map(projectInventoryEntry),
  });
}

/** Whether the projected package body differs from its captured actual body. */
export function hasLocalPreviewPackageContentChangesV1(
  inventory: LocalPreviewPackageContentInventoryV1,
): boolean {
  return inventory.entries.some(({ contentChangedFromActual }) => (
    contentChangedFromActual
  ));
}

/** Whether any package-content workspace value differs from captured actual. */
export function hasLocalPreviewPackageWorkspaceChangesV1(
  inventory: LocalPreviewPackageContentInventoryV1,
): boolean {
  return inventory.entries.some(({
    contentChangedFromActual,
    switchChangedFromActual,
  }) => contentChangedFromActual || switchChangedFromActual);
}

type DetailFieldSource =
  | Readonly<{ status: 'value'; value: LocalJsonValue }>
  | Readonly<{ status: 'missing' | 'unavailable' }>;

function projectDetailFieldSource(
  raw: LocalJsonObject | null,
  key: PreviewerContentField['key'],
  blueprint: unknown,
): DetailFieldSource {
  if (raw === null) return Object.freeze({ status: 'unavailable' });
  const value = raw[key];
  if (value === undefined) return Object.freeze({ status: 'missing' });
  return Object.freeze({
    status: 'value',
    value: projectControlledFields(value, blueprint) as LocalJsonValue,
  });
}

function detailFieldsEqual(
  left: DetailFieldSource,
  right: DetailFieldSource,
): boolean | null {
  if (left.status === 'unavailable' || right.status === 'unavailable') return null;
  // One projected source; comparing it with the original validated it.
  if (left === right) return true;
  if (left.status === 'missing' || right.status === 'missing') {
    return left.status === right.status;
  }
  if (left.status !== 'value' || right.status !== 'value') return null;
  return canonicalJsonEquals(left.value, right.value);
}

const utf8Encoder = new TextEncoder();
// One field preview's bytes at most. encodeInto stops before a scalar that
// does not fit and reports the UTF-16 units it consumed.
const fieldPreviewScratch = new Uint8Array(
  LOCAL_PREVIEW_PACKAGE_CONTENT_DETAIL_LIMITS_V1.fieldPreviewUtf8Bytes,
);

type FieldPreview = z.infer<typeof fieldPreviewSchemaV1>;

function fieldPreviewLimit(availableBytes: number): number {
  return Math.max(0, Math.min(
    availableBytes,
    LOCAL_PREVIEW_PACKAGE_CONTENT_DETAIL_LIMITS_V1.fieldPreviewUtf8Bytes,
  ));
}

/** A bounded prefix of canonical JSON text. */
function canonicalTextPreview(text: string, limit: number): FieldPreview {
  const { read, written } = utf8Encoder.encodeInto(text, fieldPreviewScratch.subarray(0, limit));
  return Object.freeze({
    status: 'value',
    preview: read === text.length ? text : text.slice(0, read),
    utf8Bytes: written,
    truncated: read < text.length,
  });
}

type ProjectedFieldPreview = Readonly<{
  source: DetailFieldSource;
  preview: FieldPreview;
  limit: number;
  text?: string;
}>;

/**
 * Formats each value at most once. A source shared with an earlier preview
 * reuses its canonical text, and the preview itself when its bytes still fit
 * a budget no larger than before: encodeInto then stops at the same scalar.
 */
function projectFieldPreview(
  source: DetailFieldSource,
  availableBytes: number,
  earlier?: ProjectedFieldPreview,
): ProjectedFieldPreview {
  const limit = fieldPreviewLimit(availableBytes);
  if (source.status !== 'value') return { source, limit, preview: Object.freeze({ status: source.status }) };
  const shared = earlier?.source === source ? earlier : undefined;
  if (shared?.preview.status === 'value' && limit <= shared.limit && shared.preview.utf8Bytes <= limit) {
    return shared;
  }
  const text = shared?.text ?? canonicalizeJson(source.value);
  return { source, limit, preview: canonicalTextPreview(text, limit), text };
}

/**
 * Projects only one explicitly selected entry. Controlled values are rendered
 * as bounded canonical-JSON previews; locators, switches, and the full local
 * record cannot enter this cross-Worker envelope. Only the entry display title
 * (the release entry's Workshop label) is surfaced, via the shared inventory projection.
 */
export function projectLocalPreviewPackageContentEntryDetailV1(
  state: LocalPreviewPackageContentStateV1,
  entryId: string,
): LocalPreviewPackageContentSelectedEntryDetailV1 {
  const entry = state.entries.find((candidate) => candidate.entryId === entryId);
  if (!entry) fail('ENTRY_UNKNOWN');
  let remainingBytes =
    LOCAL_PREVIEW_PACKAGE_CONTENT_DETAIL_LIMITS_V1.totalPreviewUtf8Bytes;
  let previewUtf8Bytes = 0;
  const kind = previewerEntryKind(entry.kind);
  const originalValues: Readonly<Record<string, unknown>> = entry.originalContent;
  const fields = kind.fields.map((descriptor) => {
    const originalValue = originalValues[descriptor.key];
    if (originalValue === undefined) fail('RELEASE_IDENTITY_MISMATCH');
    const originalSource: DetailFieldSource = Object.freeze({
      status: 'value',
      value: originalValue as LocalJsonValue,
    });
    // Whole values stay visible, such as replaced script `data` keys.
    const blueprint = kind.wholeFields ? null : originalValue;
    const actualSource = projectDetailFieldSource(
      entry.actual.raw,
      descriptor.key,
      blueprint,
    );
    // Frozen state: a proposal that kept this field's value projects the same source.
    const { actual: { raw: actualRaw }, proposed: { raw: proposedRaw } } = entry;
    const proposedSource = proposedRaw === actualRaw
      || (actualRaw !== null && proposedRaw !== null && proposedRaw[descriptor.key] === actualRaw[descriptor.key])
      ? actualSource
      : projectDetailFieldSource(proposedRaw, descriptor.key, blueprint);
    const spend = (projected: ProjectedFieldPreview) => {
      if (projected.preview.status === 'value') {
        previewUtf8Bytes += projected.preview.utf8Bytes;
        remainingBytes -= projected.preview.utf8Bytes;
      }
      return projected;
    };
    const actualPreview = spend(projectFieldPreview(actualSource, remainingBytes));
    const original = spend(projectFieldPreview(originalSource, remainingBytes)).preview;
    const proposed = spend(projectFieldPreview(proposedSource, remainingBytes, actualPreview)).preview;
    const actual = actualPreview.preview;
    const actualMatchesOriginal = detailFieldsEqual(actualSource, originalSource);
    const proposedMatchesOriginal = proposedSource === actualSource
      ? actualMatchesOriginal
      : detailFieldsEqual(proposedSource, originalSource);
    const proposedMatchesActual = detailFieldsEqual(proposedSource, actualSource);
    return {
      fieldId: descriptor.fieldId,
      label: descriptor.label,
      actual,
      original,
      proposed,
      actualChangedFromOriginal: actualMatchesOriginal === null
        ? null
        : !actualMatchesOriginal,
      proposedChangedFromOriginal: proposedMatchesOriginal === null
        ? null
        : !proposedMatchesOriginal,
      proposedChangedFromActual: proposedMatchesActual === null
        ? null
        : !proposedMatchesActual,
      truncated: [actual, original, proposed].some((preview) => (
        preview.status === 'value' && preview.truncated
      )),
    };
  });
  const result = localPreviewPackageContentEntryDetailSchemaV1.parse({
    schemaVersion: 1,
    packageId: state.packageId,
    version: state.version,
    availability: state.availability,
    entry: projectInventoryEntry(entry),
    fields,
    truncated: fields.some((field) => field.truncated),
    usage: { fields: fields.length, previewUtf8Bytes },
  });
  return deepFreezeLocalPreviewValue(
    result,
  ) as LocalPreviewPackageContentSelectedEntryDetailV1;
}
