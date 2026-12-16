import { canonicalizeJson, canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { workshopContentNameSchema } from '@daoyuan/domain/dymod/content-text';
import type {
  WorkshopTavernObservableEntryV2,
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
} from '@daoyuan/domain/entry-content';
import { workshopEntryLabel } from '@daoyuan/domain/entry-content/facts';

import { deepFreezeLocalPreviewValue } from './actual-state';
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
import type {
  LocalEntryContentIdentityV1,
  LocalSnapshotV1,
} from './local-snapshot';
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
  type PreviewerControlledValue,
  type PreviewerEntryBody,
} from './kinds';

// Package content is installation content: only the physical entries the
// host installs, which a release adds.
type ReleaseDocumentEntry = LocalPreviewInstallableAddedEntryV1;

type LocalPreviewPackageControlledContentV1 = Readonly<{
  kind: ReleaseDocumentEntry['type'];
  value: PreviewerControlledValue<ReleaseDocumentEntry['type']>;
}>;

type PackageEntrySourceV1 = PreviewerEntryBody<ReleaseDocumentEntry['type']>;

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

type LocalPreviewPackageContentDiagnosticCodeV1 =
  typeof localPreviewPackageContentDiagnosticCodes[number];

type LocalPreviewPackageContentDiagnosticV1 = Readonly<{
  code: LocalPreviewPackageContentDiagnosticCodeV1;
  effect: 'warning' | 'blocking';
}>;

type LocatedPackageEntryContentV1 = Readonly<{
  source: InstalledPackageMarkerSourceV1;
  raw: LocalJsonObject;
  enabled: boolean | null;
  contentIdentity: LocalEntryContentIdentityV1 | null;
  normalizedContent: LocalPreviewPackageControlledContentV1 | null;
  contentStatus: Exclude<LocalPreviewPackageContentStatusV1, 'unverified'>;
}>;

type UnlocatedPackageEntryContentV1 = Readonly<{
  source: null;
  raw: null;
  enabled: null;
  contentIdentity: null;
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
  originalContent: LocalPreviewPackageControlledContentV1;
  originalIdentity: WorkshopTavernObservableEntryV2 | null;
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

const localPreviewPackageContentFieldIds = [
  'worldbook.keys',
  'worldbook.secondary_keys',
  'worldbook.content',
  'worldbook.constant',
  'worldbook.selective',
  'worldbook.insertion_order',
  'worldbook.position',
  'worldbook.use_regex',
  'worldbook.extensions',
  'character.worldbook.keys',
  'character.worldbook.secondary_keys',
  'character.worldbook.content',
  'character.worldbook.constant',
  'character.worldbook.selective',
  'character.worldbook.insertion_order',
  'character.worldbook.position',
  'character.worldbook.use_regex',
  'character.worldbook.extensions',
  'regex.runOnEdit',
  'regex.findRegex',
  'regex.trimStrings',
  'regex.replaceString',
  'regex.placement',
  'regex.substituteRegex',
  'regex.minDepth',
  'regex.maxDepth',
  'regex.markdownOnly',
  'regex.promptOnly',
  'script.name',
  'script.content',
  'script.info',
  'script.button',
  'script.data',
  'script.export_with',
] as const;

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

const packageContentFieldDetailSchemaV1 = z.object({
  fieldId: z.enum(localPreviewPackageContentFieldIds),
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

export type LocalPreviewPackageContentOperationV1 =
  | Readonly<{ kind: 'restore-entry-original'; entryId: string }>
  | Readonly<{ kind: 'reset-entry-switch-default'; entryId: string }>
  | Readonly<{ kind: 'restore-package-original' }>;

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

function normalizeControlledContent(
  kind: ReleaseDocumentEntry['type'],
  raw: LocalJsonObject,
  source: PackageEntrySourceV1,
  original: LocalPreviewPackageControlledContentV1,
): LocalPreviewPackageControlledContentV1 | null {
  const value = previewerEntryKind(kind).normalize(raw, source, original.value);
  return value === null ? null : Object.freeze({ kind, value });
}

function contentEqual(
  left: LocalPreviewPackageControlledContentV1,
  right: LocalPreviewPackageControlledContentV1,
): boolean {
  return left.kind === right.kind
    && canonicalJsonEquals(left.value, right.value);
}

function currentContentEqual(
  leftNormalized: LocalPreviewPackageControlledContentV1 | null,
  leftIdentity: LocalEntryContentIdentityV1 | null,
  rightNormalized: LocalPreviewPackageControlledContentV1 | null,
  rightIdentity: LocalEntryContentIdentityV1 | null,
): boolean {
  const leftObservable = leftIdentity?.kind === 'tavern-observable'
    ? leftIdentity.value
    : null;
  const rightObservable = rightIdentity?.kind === 'tavern-observable'
    ? rightIdentity.value
    : null;
  if (leftObservable !== null || rightObservable !== null) {
    return leftObservable !== null
      && rightObservable !== null
      && jsonEqual(leftObservable, rightObservable);
  }
  return leftNormalized !== null
    && rightNormalized !== null
    && contentEqual(leftNormalized, rightNormalized);
}

function contentStatus(
  normalized: LocalPreviewPackageControlledContentV1 | null,
  original: LocalPreviewPackageControlledContentV1,
  contentIdentity: LocalEntryContentIdentityV1 | null,
  originalIdentity: WorkshopTavernObservableEntryV2 | null,
): Exclude<LocalPreviewPackageContentStatusV1, 'unverified'> {
  const signedIdentity: LocalEntryContentIdentityV1 | null =
    originalIdentity === null
      ? null
      : { kind: 'tavern-observable', value: originalIdentity };
  return currentContentEqual(
    normalized,
    contentIdentity,
    original,
    signedIdentity,
  )
    ? 'exact'
    : 'modified-package-content';
}

function locateSource(
  snapshot: LocalSnapshotV1,
  claims: ReadonlyMap<string, InstalledPackageReleaseRecognitionV1['entries'][number]>,
  entryId: string,
  kind: ReleaseDocumentEntry['type'],
): Readonly<{
  source: InstalledPackageMarkerSourceV1;
  raw: LocalJsonObject;
  enabled: boolean | null;
  contentIdentity: LocalEntryContentIdentityV1 | null;
}> | null {
  const claim = claims.get(entryId);
  const source = claim?.sources.length === 1 ? claim.sources[0] : undefined;
  if (!source || source.kind !== installedEntrySourceKindV1(kind)) return null;
  const projection = previewerEntrySource(source.kind).projections(snapshot)[source.sourceIndex];
  if (!projection) return null;
  const { contentIdentity, enabled } = projection;
  const raw = projection.kind === 'script' || contentIdentity.kind === 'tavern-observable'
    ? tavernCompatibilityRecord(projection)
    : contentIdentity.value;
  return isLocalJsonObject(raw) ? Object.freeze({ source, raw, enabled, contentIdentity }) : null;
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
  const original: LocalPreviewPackageControlledContentV1 = Object.freeze({
    kind: definition.type,
    value: tavern === undefined || originalIdentity === null
      ? kind.controlled(source)
      : kind.controlled(tavern.parse({
          ...source,
          ...projectWorkshopTavernObservableToCompatibilityContentV1(originalIdentity),
        })),
  });
  const located = locateSource(snapshot, claims, entryId, definition.type);
  if (located === null) {
    const unavailable = Object.freeze({
      source: null,
      raw: null,
      enabled: null,
      contentIdentity: null,
      normalizedContent: null,
      contentStatus: 'unverified' as const,
    });
    return Object.freeze({
      entryId,
      kind: definition.type,
      title: workshopEntryLabel(definition),
      defaultEnabled: definition.defaultEnabled,
      originalContent: original,
      originalIdentity,
      actual: unavailable,
      proposed: unavailable,
      proposedBodyMode: 'preserve-current',
    });
  }

  const normalized = normalizeControlledContent(
    definition.type,
    located.raw,
    source,
    original,
  );
  const actual = Object.freeze({
    ...located,
    normalizedContent: normalized,
    contentStatus: contentStatus(
      normalized,
      original,
      located.contentIdentity,
      originalIdentity,
    ),
  });
  return Object.freeze({
    entryId,
    kind: definition.type,
    title: workshopEntryLabel(definition),
    defaultEnabled: definition.defaultEnabled,
    originalContent: original,
    originalIdentity,
    actual,
    proposed: actual,
    proposedBodyMode: 'preserve-current',
  });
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
  }) as LocalPreviewPackageContentStateV1;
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
  // A kind compared whole takes every release field whole, script `data` included.
  const merged = previewerEntryKind(entry.kind).wholeFields
    ? { ...entry.proposed.raw, ...entry.originalContent.value } as LocalJsonValue
    : mergeControlledFields(
        entry.proposed.raw,
        entry.originalContent.value,
      );
  if (!isLocalJsonObject(merged)) fail('ENTRY_UNAVAILABLE');
  return {
    ...entry,
    proposedBodyMode: 'restore-signed',
    proposed: {
      ...entry.proposed,
      raw: merged,
      contentIdentity: entry.originalIdentity === null
        ? entry.proposed.contentIdentity
        : { kind: 'tavern-observable', value: entry.originalIdentity },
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

/** Applies one immutable, workspace-scoped content action. */
export function applyLocalPreviewPackageContentOperationV1(
  state: LocalPreviewPackageContentStateV1,
  operation: LocalPreviewPackageContentOperationV1,
): LocalPreviewPackageContentStateV1 {
  if (operation.kind === 'restore-package-original') {
    return deepFreezeLocalPreviewValue({
      ...state,
      entries: state.entries.map((entry) => (
        entry.proposed.contentStatus === 'modified-package-content'
          ? restoreEntryOriginal(entry)
          : entry
      )),
    }) as LocalPreviewPackageContentStateV1;
  }

  const index = state.entries.findIndex(({ entryId }) => entryId === operation.entryId);
  if (index < 0) fail('ENTRY_UNKNOWN');
  const entry = state.entries[index]!;
  if (entry.proposed.raw === null) fail('ENTRY_UNAVAILABLE');
  const next = operation.kind === 'restore-entry-original'
    ? restoreEntryOriginal(entry)
    : synchronizeEntrySwitch(entry, entry.defaultEnabled);
  if (next === entry) return state;
  const entries = state.entries.slice();
  entries[index] = next;
  return deepFreezeLocalPreviewValue({ ...state, entries });
}

function jsonEqual(left: unknown, right: unknown): boolean {
  try {
    return canonicalJsonEquals(left, right);
  } catch {
    return false;
  }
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

function diagnostics(
  entry: LocalPreviewPackageContentEntryStateV1,
): readonly LocalPreviewPackageContentDiagnosticV1[] {
  if (entry.actual.contentStatus === 'exact') return Object.freeze([]);
  return Object.freeze([Object.freeze(entry.actual.contentStatus === 'unverified'
    ? {
        code: 'PACKAGE_RELEASE_ENTRY_CONTENT_UNVERIFIED' as const,
        effect: 'blocking' as const,
      }
    : {
        code: 'PACKAGE_RELEASE_ENTRY_CONTENT_MODIFIED' as const,
        effect: 'warning' as const,
      })]);
}

function projectInventoryEntry(entry: LocalPreviewPackageContentEntryStateV1) {
  return {
    detailId: entry.entryId,
    entryId: entry.entryId,
    kind: entry.kind,
    title: entry.title,
    actualContentStatus: entry.actual.contentStatus,
    proposedContentStatus: entry.proposed.contentStatus,
    contentChangedFromActual: entry.proposedBodyMode === 'restore-signed' && entry.actual.contentStatus !== 'exact',
    actualEnabled: entry.actual.enabled,
    proposedEnabled: entry.proposed.enabled,
    defaultEnabled: entry.defaultEnabled,
    switchChangedFromActual: entry.actual.enabled !== entry.proposed.enabled,
    diagnostics: diagnostics(entry),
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
  if (left.status === 'missing' || right.status === 'missing') {
    return left.status === right.status;
  }
  if (left.status !== 'value' || right.status !== 'value') return null;
  return canonicalJsonEquals(left.value, right.value);
}

const utf8Encoder = new TextEncoder();

function truncateUtf8(input: string, maxBytes: number): Readonly<{
  value: string;
  utf8Bytes: number;
  truncated: boolean;
}> {
  const inputBytes = utf8Encoder.encode(input).byteLength;
  if (inputBytes <= maxBytes) {
    return Object.freeze({ value: input, utf8Bytes: inputBytes, truncated: false });
  }
  let value = '';
  let utf8Bytes = 0;
  for (const character of input) {
    const characterBytes = utf8Encoder.encode(character).byteLength;
    if (utf8Bytes + characterBytes > maxBytes) break;
    value += character;
    utf8Bytes += characterBytes;
  }
  return Object.freeze({ value, utf8Bytes, truncated: true });
}

function projectFieldPreview(
  source: DetailFieldSource,
  availableBytes: number,
): z.infer<typeof fieldPreviewSchemaV1> {
  if (source.status !== 'value') return Object.freeze({ status: source.status });
  const limit = Math.max(0, Math.min(
    availableBytes,
    LOCAL_PREVIEW_PACKAGE_CONTENT_DETAIL_LIMITS_V1.fieldPreviewUtf8Bytes,
  ));
  const preview = truncateUtf8(canonicalizeJson(source.value), limit);
  return Object.freeze({
    status: 'value',
    preview: preview.value,
    utf8Bytes: preview.utf8Bytes,
    truncated: preview.truncated,
  });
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
  const originalValues = entry.originalContent.value as unknown as Readonly<Record<string, LocalJsonValue>>;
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
    const proposedSource = projectDetailFieldSource(
      entry.proposed.raw,
      descriptor.key,
      blueprint,
    );
    const actual = projectFieldPreview(actualSource, remainingBytes);
    if (actual.status === 'value') {
      previewUtf8Bytes += actual.utf8Bytes;
      remainingBytes -= actual.utf8Bytes;
    }
    const original = projectFieldPreview(originalSource, remainingBytes);
    if (original.status === 'value') {
      previewUtf8Bytes += original.utf8Bytes;
      remainingBytes -= original.utf8Bytes;
    }
    const proposed = projectFieldPreview(proposedSource, remainingBytes);
    if (proposed.status === 'value') {
      previewUtf8Bytes += proposed.utf8Bytes;
      remainingBytes -= proposed.utf8Bytes;
    }
    const actualMatchesOriginal = detailFieldsEqual(actualSource, originalSource);
    const proposedMatchesOriginal = detailFieldsEqual(proposedSource, originalSource);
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
