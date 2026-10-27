import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';
import { workshopContentNameSchema } from '@daoyuan/domain/dymod/content-text';
import {
  projectWorkshopDymodRegexObservableV2,
  projectWorkshopDymodWorldbookObservableV2,
} from '@daoyuan/rules/tavern-projection';
import type {
  WorkshopTavernObservableEntryV2,
  WorkshopTavernObservedRegexV1,
  WorkshopTavernObservedWorldbookEntryV2,
  WorkshopTavernPlanReleaseV1,
} from '@daoyuan/domain/tavern';
import { observeTavernHelperScriptTreesV1 } from '@daoyuan/domain/tavern/helper-script';
import {
  resolveWorkshopTavernUnrecordedLedgerRegexV1,
  type WorkshopTavernSignedRegexEvidenceV1,
  type WorkshopTavernUnrecordedLedgerRegexResultV1,
} from '@daoyuan/rules/tavern-apply';
import { z } from 'zod';

import {
  entryIdSchema,
  packageIdSchemaV1,
  packageVersionSchema,
  regexEntrySchemaV1,
  worldbookEntrySchemaV1,
  type RegexEntryV1,
  type ScriptEntryV1,
  type WorldbookEntryV1,
} from '@daoyuan/domain/mod-content';
import type { ReleaseDocumentEntryV3 } from '@daoyuan/domain/registry/release-document';

import { deepFreezeLocalPreviewValue } from './actual-state';
import {
  installedEntrySourceKindV1,
  type InstalledPackageMarkerSourceV1,
  type InstalledPackageReleaseRecognitionV1,
} from './installed-package-recognition';
import type { LocalJsonObject, LocalJsonValue } from './bounded-json';
import type {
  LocalEntryContentIdentityV1,
  LocalSnapshotV1,
} from './local-snapshot';
import type { HydratedReleaseDocumentV1 } from './release-document-closure';
import {
  projectWorkshopTavernObservableToCompatibilityContentV1,
} from './tavern-content-compatibility';

const worldbookControlledKeys = [
  'keys',
  'secondary_keys',
  'content',
  'constant',
  'selective',
  'insertion_order',
  'position',
  'use_regex',
  'extensions',
] as const satisfies readonly (keyof WorldbookEntryV1)[];

const regexControlledKeys = [
  'runOnEdit',
  'findRegex',
  'trimStrings',
  'replaceString',
  'placement',
  'substituteRegex',
  'minDepth',
  'maxDepth',
  'markdownOnly',
  'promptOnly',
] as const satisfies readonly (keyof RegexEntryV1)[];

/**
 * Every authored script field is release content. A script has no marker, so
 * unlike a worldbook comment or Regex scriptName its name is content too.
 */
const scriptControlledKeys = [
  'name',
  'content',
  'info',
  'button',
  'data',
  'export_with',
] as const satisfies readonly (keyof ScriptEntryV1)[];

type LocalPreviewWorldbookControlledContentV1 = Pick<
  WorldbookEntryV1,
  typeof worldbookControlledKeys[number]
>;

type LocalPreviewRegexControlledContentV1 = Pick<
  RegexEntryV1,
  typeof regexControlledKeys[number]
>;

type LocalPreviewScriptControlledContentV1 = Pick<
  ScriptEntryV1,
  typeof scriptControlledKeys[number]
>;

type LocalPreviewPackageControlledContentV1 =
  | Readonly<{
    kind: 'worldbook' | 'character';
    value: LocalPreviewWorldbookControlledContentV1;
  }>
  | Readonly<{
    kind: 'regex';
    value: LocalPreviewRegexControlledContentV1;
  }>
  | Readonly<{
    kind: 'script';
    value: LocalPreviewScriptControlledContentV1;
  }>;

type PackageEntrySourceV1 = WorldbookEntryV1 | RegexEntryV1 | ScriptEntryV1;

const localPreviewPackageBodyModesV1 = [
  'preserve-current',
  'restore-signed',
] as const;

type LocalPreviewPackageBodyModeV1 =
  typeof localPreviewPackageBodyModesV1[number];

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
  kind: ReleaseDocumentEntryV3['type'];
  defaultEnabled: boolean;
  originalSource: PackageEntrySourceV1;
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

/**
 * Key of package content and its inventories in every per-release lookup. The
 * Worker writes these maps and projections and Tavern planning read them.
 */
export function localPreviewPackageContentKeyV1(
  packageId: string,
  version: string,
): string {
  return `${packageId}\u0000${version}`;
}

type LocalPreviewPackageBodyIntentProjectionV1 = Readonly<{
  packageId: string;
  version: string;
  entries: readonly Readonly<{
    entryId: string;
    kind: ReleaseDocumentEntryV3['type'];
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
  kind: z.enum(['worldbook', 'character', 'regex', 'script']),
  /** Entry display title: worldbook or character comment, regex scriptName or script name; may be empty. */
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

const localPreviewPackageContentInventorySchemaV1 = z.object({
  schemaVersion: z.literal(1),
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  availability: z.enum(['available', 'yanked']),
  entries: z.array(packageContentInventoryEntrySchemaV1).max(4_096),
});

export type LocalPreviewPackageContentInventoryV1 = z.infer<
  typeof localPreviewPackageContentInventorySchemaV1
>;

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

type LocalPreviewPackageContentFieldIdV1 =
  typeof localPreviewPackageContentFieldIds[number];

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

const localPreviewPackageContentOperationSchemaV1 = z.discriminatedUnion(
  'kind',
  [
    z.strictObject({
      kind: z.literal('restore-entry-original'),
      entryId: entryIdSchema,
    }),
    z.strictObject({ kind: z.literal('restore-package-original') }),
    z.strictObject({
      kind: z.literal('reset-entry-switch-default'),
      entryId: entryIdSchema,
    }),
  ],
);

const localPreviewPackageContentSwitchesSchemaV1 = z.array(
  z.strictObject({
    entryId: entryIdSchema,
    enabled: z.boolean().nullable(),
  }),
).max(4_096).superRefine((entries, context) => {
  const ids = entries.map(({ entryId }) => entryId);
  if (new Set(ids).size !== ids.length) {
    context.addIssue({
      code: 'custom',
      message: 'Package content switch entry IDs must be unique',
    });
  }
});

export type LocalPreviewPackageContentOperationV1 = z.infer<
  typeof localPreviewPackageContentOperationSchemaV1
>;

type LocalPreviewPackageContentInvariantErrorCode =
  | 'RELEASE_IDENTITY_MISMATCH'
  | 'RELEASE_NOT_HYDRATABLE'
  | 'ACTION_INVALID'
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

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isLocalJsonObject(value: unknown): value is LocalJsonObject {
  return isRecord(value);
}

function pickFields<
  Value extends Readonly<Record<string, unknown>>,
  const Keys extends readonly (keyof Value)[],
>(value: Value, keys: Keys): Pick<Value, Keys[number]> {
  return Object.fromEntries(keys.map((key) => [key, value[key]])) as Pick<
    Value,
    Keys[number]
  >;
}

function controlledWorldbookContent(
  entry: WorldbookEntryV1,
): LocalPreviewWorldbookControlledContentV1 {
  return pickFields(entry, worldbookControlledKeys);
}

function controlledRegexContent(
  entry: RegexEntryV1,
): LocalPreviewRegexControlledContentV1 {
  return pickFields(entry, regexControlledKeys);
}

function originalSource(
  entry: ReleaseDocumentEntryV3,
): PackageEntrySourceV1 {
  return entry.type === 'regex' || entry.type === 'script'
    ? entry.content
    : entry.content.worldbook;
}

function controlledContent(
  kind: ReleaseDocumentEntryV3['type'],
  source: PackageEntrySourceV1,
): LocalPreviewPackageControlledContentV1 {
  if (kind === 'script') {
    return Object.freeze({
      kind,
      value: pickFields(source as ScriptEntryV1, scriptControlledKeys),
    });
  }
  return kind === 'regex'
    ? Object.freeze({
        kind,
        value: controlledRegexContent(source as RegexEntryV1),
      })
    : Object.freeze({
        kind,
        value: controlledWorldbookContent(source as WorldbookEntryV1),
      });
}

/**
 * A local script record read the way Tavern Helper loads it, so a card file
 * and a Tavern capture of the same script normalize identically.
 */
function normalizeScriptContent(
  raw: LocalJsonObject,
): LocalPreviewPackageControlledContentV1 | null {
  const observed = observeTavernHelperScriptTreesV1([{ ...raw, type: 'script' }]);
  const item = observed?.[0];
  return item?.kind === 'script'
    ? Object.freeze({ kind: 'script', value: pickFields(item.script, scriptControlledKeys) })
    : null;
}

function tavernObservableContent(
  kind: Exclude<ReleaseDocumentEntryV3['type'], 'script'>,
  source: WorldbookEntryV1 | RegexEntryV1,
): WorkshopTavernObservableEntryV2 {
  return kind === 'regex'
    ? projectWorkshopDymodRegexObservableV2(source)
    : projectWorkshopDymodWorldbookObservableV2(source);
}

function controlledTavernContent(
  kind: Exclude<ReleaseDocumentEntryV3['type'], 'script'>,
  source: WorldbookEntryV1 | RegexEntryV1,
  observable: WorkshopTavernObservableEntryV2,
): LocalPreviewPackageControlledContentV1 {
  const compatibility = projectWorkshopTavernObservableToCompatibilityContentV1(
    observable,
  );
  if (kind === 'regex') {
    const parsed = regexEntrySchemaV1.parse({
      ...(source as RegexEntryV1),
      ...compatibility,
    });
    return Object.freeze({ kind, value: controlledRegexContent(parsed) });
  }
  const parsed = worldbookEntrySchemaV1.parse({
    ...(source as WorldbookEntryV1),
    ...compatibility,
  });
  return Object.freeze({ kind, value: controlledWorldbookContent(parsed) });
}

/** Selects only release-controlled fields, recursively dropping local extras. */
function projectControlledFields(raw: unknown, blueprint: unknown): unknown {
  if (!isRecord(blueprint)) return raw;
  if (!isRecord(raw)) return raw;
  return Object.fromEntries(Object.keys(blueprint).map((key) => [
    key,
    projectControlledFields(raw[key], blueprint[key]),
  ]));
}

function normalizeControlledContent(
  kind: ReleaseDocumentEntryV3['type'],
  raw: LocalJsonObject,
  source: PackageEntrySourceV1,
  original: LocalPreviewPackageControlledContentV1,
): LocalPreviewPackageControlledContentV1 | null {
  // Script fields are compared whole: local `data` keys the release lacks are
  // replaced on restore, so they must stay visible.
  if (kind === 'script') return normalizeScriptContent(raw);
  const projected = projectControlledFields(raw, original.value);
  if (!isRecord(projected)) return null;

  if (kind === 'regex') {
    const parsed = regexEntrySchemaV1.safeParse({
      ...(source as RegexEntryV1),
      ...projected,
    });
    return parsed.success
      ? Object.freeze({ kind, value: controlledRegexContent(parsed.data) })
      : null;
  }

  const parsed = worldbookEntrySchemaV1.safeParse({
    ...(source as WorldbookEntryV1),
    ...projected,
  });
  return parsed.success
    ? Object.freeze({ kind, value: controlledWorldbookContent(parsed.data) })
    : null;
}

function contentEqual(
  left: LocalPreviewPackageControlledContentV1,
  right: LocalPreviewPackageControlledContentV1,
): boolean {
  return left.kind === right.kind
    && canonicalizeJson(left.value) === canonicalizeJson(right.value);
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

function readSourceArrays(snapshot: LocalSnapshotV1): Readonly<{
  worldbooks: readonly LocalJsonValue[];
  regexes: readonly LocalJsonValue[];
}> {
  const data = snapshot.raw.data;
  if (!isRecord(data)) fail('RELEASE_IDENTITY_MISMATCH');
  const characterBook = data.character_book;
  const extensions = data.extensions;
  if (!isRecord(characterBook) || !isRecord(extensions)) {
    fail('RELEASE_IDENTITY_MISMATCH');
  }
  const worldbooks = characterBook.entries;
  const regexes = extensions.regex_scripts;
  if (!Array.isArray(worldbooks) || !Array.isArray(regexes)) {
    fail('RELEASE_IDENTITY_MISMATCH');
  }
  return { worldbooks, regexes } as const;
}

function sourceProjection(
  snapshot: LocalSnapshotV1,
  source: InstalledPackageMarkerSourceV1,
): LocalSnapshotV1['projection']['worldbooks'][number]
  | LocalSnapshotV1['projection']['regexes'][number]
  | LocalSnapshotV1['projection']['scripts'][number]
  | undefined {
  const projections: readonly (
    | LocalSnapshotV1['projection']['worldbooks'][number]
    | LocalSnapshotV1['projection']['regexes'][number]
    | LocalSnapshotV1['projection']['scripts'][number]
  )[] = source.kind === 'worldbook'
    ? snapshot.projection.worldbooks
    : source.kind === 'regex'
      ? snapshot.projection.regexes
      : snapshot.projection.scripts;
  return projections.find(({ sourceIndex }) => sourceIndex === source.sourceIndex);
}

function locateSource(
  snapshot: LocalSnapshotV1,
  claims: ReadonlyMap<string, InstalledPackageReleaseRecognitionV1['entries'][number]>,
  entryId: string,
  kind: ReleaseDocumentEntryV3['type'],
): Readonly<{
  source: InstalledPackageMarkerSourceV1;
  raw: LocalJsonObject;
  enabled: boolean | null;
  contentIdentity: LocalEntryContentIdentityV1 | null;
}> | null {
  const claim = claims.get(entryId);
  const source = claim?.sources.length === 1 ? claim.sources[0] : undefined;
  if (!source || source.kind !== installedEntrySourceKindV1(kind)) return null;
  if (source.kind === 'script') {
    // A script record is the script as Helper loaded it, in both snapshot formats.
    const projection = snapshot.projection.scripts.find(
      ({ sourceIndex }) => sourceIndex === source.sourceIndex,
    );
    if (projection === undefined) return null;
    return Object.freeze({
      source,
      raw: Object.freeze({ type: 'script', ...projection.contentIdentity.value }) as LocalJsonObject,
      enabled: projection.enabled,
      contentIdentity: projection.contentIdentity,
    });
  }
  const arrays = readSourceArrays(snapshot);
  const raw = (source.kind === 'worldbook' ? arrays.worldbooks : arrays.regexes)[
    source.sourceIndex
  ];
  if (!isLocalJsonObject(raw)) return null;
  const projection = sourceProjection(snapshot, source);
  return Object.freeze({
    source,
    raw,
    enabled: projection?.enabled ?? null,
    contentIdentity: projection?.contentIdentity ?? null,
  });
}

function createEntryState(
  snapshot: LocalSnapshotV1,
  claims: ReadonlyMap<string, InstalledPackageReleaseRecognitionV1['entries'][number]>,
  entryId: string,
  definition: ReleaseDocumentEntryV3,
): LocalPreviewPackageContentEntryStateV1 {
  const source = originalSource(definition);
  // A script is compared as Helper loads it in both formats.
  const originalIdentity = snapshot.format === 'workshop-tavern-snapshot'
    && definition.type !== 'script'
    ? tavernObservableContent(definition.type, source as WorldbookEntryV1 | RegexEntryV1)
    : null;
  const original = originalIdentity === null || definition.type === 'script'
    ? controlledContent(definition.type, source)
    : controlledTavernContent(
        definition.type,
        source as WorldbookEntryV1 | RegexEntryV1,
        originalIdentity,
      );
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
      defaultEnabled: definition.defaultEnabled,
      originalSource: source,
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
    defaultEnabled: definition.defaultEnabled,
    originalSource: source,
    originalContent: original,
    originalIdentity,
    actual,
    proposed: actual,
    proposedBodyMode: 'preserve-current',
  });
}

type CapturedInstalledPackageV1 = NonNullable<
  NonNullable<LocalSnapshotV1['tavern']>['installation']
>['packages'][number];

/** The captured Tavern Regexes, rebuilt from their lossless projections. */
function observedTavernRegexes(
  snapshot: LocalSnapshotV1,
): readonly WorkshopTavernObservedRegexV1[] {
  return snapshot.projection.regexes.flatMap(({ locator, enabled, contentIdentity }) => (
    locator === null
    || enabled === null
    || contentIdentity.kind !== 'tavern-observable'
    || contentIdentity.value.kind !== 'regex'
      ? []
      : [{
          id: locator.sourceId,
          scriptName: locator.sourceName,
          enabled,
          ...contentIdentity.value.content,
        }]
  ));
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

/** The captured Tavern entries the shared apply rules read. */
export type LocalPreviewTavernObservationsV1 = Readonly<{
  observedRegexes: readonly WorkshopTavernObservedRegexV1[];
  observedWorldbookEntries: readonly WorkshopTavernObservedWorldbookEntryV2[];
}>;

export function localPreviewTavernObservationsV1(
  snapshot: LocalSnapshotV1,
): LocalPreviewTavernObservationsV1 {
  return Object.freeze({
    observedRegexes: observedTavernRegexes(snapshot),
    observedWorldbookEntries: observedManagedWorldbookEntries(snapshot),
  });
}

type UnrecordedLedgerRegexContext = Readonly<{
  observedRegexes: readonly WorkshopTavernObservedRegexV1[];
  ledgerRegexIds: ReadonlySet<string>;
}>;

function unrecordedLedgerRegexContext(
  snapshot: LocalSnapshotV1,
): UnrecordedLedgerRegexContext {
  return {
    observedRegexes: observedTavernRegexes(snapshot),
    ledgerRegexIds: new Set(snapshot.tavern?.installation?.packages.flatMap(
      ({ entries }) => entries.flatMap((entry) => (
        entry.kind === 'regex' ? [entry.regexId] : []
      )),
    )),
  };
}

/** Evaluates the shared unrecorded Ledger Regex rule for one Ledger entry. */
function resolveUnrecordedLedgerRegex(
  context: UnrecordedLedgerRegexContext,
  installed: CapturedInstalledPackageV1,
  entryId: string,
  recordedRegexId: string,
  signed: WorkshopTavernSignedRegexEvidenceV1 | null,
): WorkshopTavernUnrecordedLedgerRegexResultV1 {
  return resolveWorkshopTavernUnrecordedLedgerRegexV1({
    release: {
      packageId: installed.packageId,
      version: installed.version,
      artifactSha256: installed.artifactSha256,
      releaseDocumentSha256: installed.releaseDocumentSha256,
    },
    entryId,
    recordedRegexId,
    ...context,
    signed,
  });
}

type SplitLedgerRegexesV1 = Readonly<{
  installed: CapturedInstalledPackageV1;
  context: UnrecordedLedgerRegexContext;
  /** The recorded Regex ID of each split entry. */
  recordedRegexIds: ReadonlyMap<string, string>;
}>;

function splitLedgerRegexes(
  snapshot: LocalSnapshotV1,
  recognition: InstalledPackageReleaseRecognitionV1,
): SplitLedgerRegexesV1 | null {
  const installed = snapshot.tavern?.installation?.packages.find(
    ({ packageId }) => packageId === recognition.packageId,
  );
  if (
    installed === undefined
    || installed.version !== recognition.version
    || !installed.artifactSha256.startsWith(recognition.artifactSha256Prefix)
    || (
      recognition.artifactSha256 !== null
      && recognition.artifactSha256 !== installed.artifactSha256
    )
  ) {
    return null;
  }
  const context = unrecordedLedgerRegexContext(snapshot);
  const recordedRegexIds = new Map<string, string>();
  for (const claim of recognition.entries) {
    const source = claim.sources.length === 1 ? claim.sources[0] : undefined;
    const recorded = installed.entries.find(
      ({ entryId }) => entryId === claim.entryId,
    );
    if (source?.kind !== 'regex' || recorded?.kind !== 'regex') continue;
    if (
      sourceProjection(snapshot, source)?.locator
      && resolveUnrecordedLedgerRegex(
        context,
        installed,
        claim.entryId,
        recorded.regexId,
        null,
      ).status !== 'recorded-present'
    ) {
      recordedRegexIds.set(claim.entryId, recorded.regexId);
    }
  }
  return { installed, context, recordedRegexIds };
}

/**
 * Entries of an exactly installed release whose Regex the Ledger records
 * under another ID that is absent, while an unrecorded Regex carries the
 * entry's marker. An interrupted apply leaves this split; the entry is
 * missing by the Ledger and its unrecorded Regex is orphan content.
 */
export function localPreviewUnrecordedLedgerRegexEntryIdsV1(
  snapshot: LocalSnapshotV1,
  recognition: InstalledPackageReleaseRecognitionV1,
): ReadonlySet<string> {
  return new Set(splitLedgerRegexes(snapshot, recognition)?.recordedRegexIds.keys());
}

/**
 * The shared rule's verdict for each split entry of the release, against the
 * signed release the plan carries as its evidence. Only a stand-in may cover
 * the entry; the Worker keeps no acceptance condition of its own.
 */
export function resolveLocalPreviewUnrecordedLedgerRegexesV1(
  snapshot: LocalSnapshotV1,
  recognition: InstalledPackageReleaseRecognitionV1,
  signed: Readonly<{
    release: WorkshopTavernPlanReleaseV1;
    document: HydratedReleaseDocumentV1['document'];
  }>,
): ReadonlyMap<string, WorkshopTavernUnrecordedLedgerRegexResultV1> {
  const split = splitLedgerRegexes(snapshot, recognition);
  const results = new Map<string, WorkshopTavernUnrecordedLedgerRegexResultV1>();
  for (const [entryId, recordedRegexId] of split?.recordedRegexIds ?? []) {
    const definition = signed.document.entries[entryId];
    results.set(entryId, resolveUnrecordedLedgerRegex(
      split!.context,
      split!.installed,
      entryId,
      recordedRegexId,
      {
        release: signed.release,
        package: signed.document.package,
        entry: definition === undefined
          ? undefined
          : definition.type === 'regex'
            ? { kind: 'regex', content: definition.content }
            : { kind: definition.type },
      },
    ));
  }
  return results;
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

  const claims = new Map(input.recognition.entries.map((claim) => (
    [claim.entryId, claim] as const
  )));
  // A split entry is missing by the Ledger, so like any missing entry it
  // starts as a signed restore; preserving it would be an identity conflict.
  const unrecorded = localPreviewUnrecordedLedgerRegexEntryIdsV1(
    input.snapshot,
    input.recognition,
  );
  const entries = Object.entries(document.entries)
    .sort(([left], [right]) => compareUtf16CodeUnits(left, right))
    .map(([entryId, definition]) => createEntryState(
      input.snapshot,
      claims,
      entryId,
      definition,
    ))
    .map((entry) => (
      unrecorded.has(entry.entryId) ? restoreEntryOriginal(entry) : entry
    ));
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

function updateProposedRaw(
  entry: LocalPreviewPackageContentEntryStateV1,
  raw: LocalJsonObject,
  enabled: boolean | null,
  bodyMode: LocalPreviewPackageBodyModeV1 = entry.proposedBodyMode,
): LocalPreviewPackageContentEntryStateV1 {
  const source = entry.proposed.source;
  if (source === null) fail('ENTRY_UNAVAILABLE');
  const normalized = normalizeControlledContent(
    entry.kind,
    raw,
    entry.originalSource,
    entry.originalContent,
  );
  const contentIdentity = entry.originalIdentity !== null
    && bodyMode === 'restore-signed'
    ? Object.freeze({
        kind: 'tavern-observable' as const,
        value: entry.originalIdentity,
      })
    : entry.proposed.contentIdentity;
  return Object.freeze({
    ...entry,
    proposedBodyMode: bodyMode,
    proposed: Object.freeze({
      source,
      raw,
      enabled,
      contentIdentity,
      normalizedContent: normalized,
      contentStatus: contentStatus(
        normalized,
        entry.originalContent,
        contentIdentity,
        entry.originalIdentity,
      ),
    }),
  });
}

function requireEntry(
  state: LocalPreviewPackageContentStateV1,
  entryId: string,
): LocalPreviewPackageContentEntryStateV1 {
  const entry = state.entries.find((candidate) => candidate.entryId === entryId);
  if (!entry) fail('ENTRY_UNKNOWN');
  if (entry.proposed.raw === null || entry.proposed.source === null) {
    fail('ENTRY_UNAVAILABLE');
  }
  return entry;
}

function replaceEntry(
  state: LocalPreviewPackageContentStateV1,
  replacement: LocalPreviewPackageContentEntryStateV1,
): LocalPreviewPackageContentStateV1 {
  return deepFreezeLocalPreviewValue({
    ...state,
    entries: state.entries.map((entry) => (
      entry.entryId === replacement.entryId ? replacement : entry
    )),
  }) as LocalPreviewPackageContentStateV1;
}

function restoreEntryOriginal(
  entry: LocalPreviewPackageContentEntryStateV1,
): LocalPreviewPackageContentEntryStateV1 {
  if (entry.proposed.raw === null) fail('ENTRY_UNAVAILABLE');
  // A restored script takes every release field whole, `data` included.
  const merged = entry.kind === 'script'
    ? { ...entry.proposed.raw, ...entry.originalContent.value } as LocalJsonValue
    : mergeControlledFields(
        entry.proposed.raw,
        entry.originalContent.value,
      );
  if (!isLocalJsonObject(merged)) fail('ENTRY_UNAVAILABLE');
  return updateProposedRaw(
    entry,
    merged,
    entry.proposed.enabled,
    'restore-signed',
  );
}

function resetEntrySwitchDefault(
  entry: LocalPreviewPackageContentEntryStateV1,
): LocalPreviewPackageContentEntryStateV1 {
  if (entry.proposed.raw === null) fail('ENTRY_UNAVAILABLE');
  const raw: LocalJsonObject = entry.kind === 'regex'
    ? { ...entry.proposed.raw, disabled: !entry.defaultEnabled }
    : { ...entry.proposed.raw, enabled: entry.defaultEnabled };
  return updateProposedRaw(entry, raw, entry.defaultEnabled);
}

function synchronizeEntrySwitch(
  entry: LocalPreviewPackageContentEntryStateV1,
  enabled: boolean | null,
): LocalPreviewPackageContentEntryStateV1 {
  if (entry.proposed.raw === null) {
    return entry;
  }
  if (enabled === null) {
    const rawSwitch = entry.kind === 'regex'
      ? entry.proposed.raw.disabled
      : entry.proposed.raw.enabled;
    if (typeof rawSwitch === 'boolean') fail('SWITCH_IDENTITY_MISMATCH');
    return entry;
  }
  const raw: LocalJsonObject = entry.kind === 'regex'
    ? { ...entry.proposed.raw, disabled: !enabled }
    : { ...entry.proposed.raw, enabled };
  return updateProposedRaw(entry, raw, enabled);
}

/**
 * Keeps this Worker-owned body workspace aligned with Proposal, which remains
 * the sole owner of switch actions. The input must be an exact entry-ID
 * permutation; partial or foreign package state fails closed.
 */
export function synchronizeLocalPreviewPackageContentSwitchesV1(
  state: LocalPreviewPackageContentStateV1,
  input: unknown,
): LocalPreviewPackageContentStateV1 {
  const parsed = localPreviewPackageContentSwitchesSchemaV1.safeParse(input);
  if (!parsed.success || parsed.data.length !== state.entries.length) {
    fail('SWITCH_IDENTITY_MISMATCH');
  }
  const enabledByEntryId = new Map(parsed.data.map((entry) => (
    [entry.entryId, entry.enabled] as const
  )));
  if (state.entries.some(({ entryId }) => !enabledByEntryId.has(entryId))) {
    fail('SWITCH_IDENTITY_MISMATCH');
  }
  return deepFreezeLocalPreviewValue({
    ...state,
    entries: state.entries.map((entry) => synchronizeEntrySwitch(
      entry,
      enabledByEntryId.get(entry.entryId) ?? null,
    )),
  }) as LocalPreviewPackageContentStateV1;
}

/** Applies one immutable, workspace-scoped content action. */
export function applyLocalPreviewPackageContentOperationV1(
  state: LocalPreviewPackageContentStateV1,
  input: unknown,
): LocalPreviewPackageContentStateV1 {
  const parsed = localPreviewPackageContentOperationSchemaV1.safeParse(input);
  if (!parsed.success) fail('ACTION_INVALID');

  if (parsed.data.kind === 'restore-package-original') {
    if (state.entries.some(({ proposed }) => proposed.raw === null)) {
      fail('ENTRY_UNAVAILABLE');
    }
    return deepFreezeLocalPreviewValue({
      ...state,
      entries: state.entries.map(restoreEntryOriginal),
    }) as LocalPreviewPackageContentStateV1;
  }

  const entry = requireEntry(state, parsed.data.entryId);
  return replaceEntry(
    state,
    parsed.data.kind === 'restore-entry-original'
      ? restoreEntryOriginal(entry)
      : resetEntrySwitchDefault(entry),
  );
}

function rawEntryEnabled(
  kind: ReleaseDocumentEntryV3['type'],
  raw: LocalJsonObject,
): boolean | null {
  const value = kind === 'regex' ? raw.disabled : raw.enabled;
  return typeof value !== 'boolean'
    ? null
    : kind === 'regex'
      ? !value
      : value;
}

function jsonEqual(left: unknown, right: unknown): boolean {
  try {
    return canonicalizeJson(left) === canonicalizeJson(right);
  } catch {
    return false;
  }
}

function validatedNormalizedContent(
  entry: LocalPreviewPackageContentEntryStateV1,
  snapshot: PackageEntryContentSnapshotV1,
): LocalPreviewPackageControlledContentV1 {
  if (
    snapshot.source === null
    || snapshot.raw === null
    || snapshot.normalizedContent === null
    || snapshot.source.kind !== installedEntrySourceKindV1(entry.kind)
    || rawEntryEnabled(entry.kind, snapshot.raw) !== snapshot.enabled
  ) {
    fail('BODY_INTENT_INVALID');
  }
  const normalized = normalizeControlledContent(
    entry.kind,
    snapshot.raw,
    entry.originalSource,
    entry.originalContent,
  );
  if (
    normalized === null
    || normalized.kind !== entry.kind
    || snapshot.normalizedContent.kind !== entry.kind
    || !jsonEqual(normalized, snapshot.normalizedContent)
    || snapshot.contentStatus !== contentStatus(
      normalized,
      entry.originalContent,
      snapshot.contentIdentity,
      entry.originalIdentity,
    )
  ) {
    fail('BODY_INTENT_INVALID');
  }
  return normalized;
}

/**
 * Projects the only package-body authority allowed to leave the Worker domain.
 * The private raw entries are used solely to revalidate Worker state and are
 * replaced by a bounded intent enum before the planner can construct a wire
 * plan.
 */
export function projectLocalPreviewPackageBodyIntentV1(
  state: LocalPreviewPackageContentStateV1,
): LocalPreviewPackageBodyIntentProjectionV1 {
  if (
    !packageIdSchemaV1.safeParse(state.packageId).success
    || !packageVersionSchema.safeParse(state.version).success
    || (state.availability !== 'available' && state.availability !== 'yanked')
    || state.entries.length > 4_096
  ) {
    fail('BODY_INTENT_INVALID');
  }
  const seenEntryIds = new Set<string>();
  const entries = state.entries.flatMap((entry) => {
    if (
      !entryIdSchema.safeParse(entry.entryId).success
      || seenEntryIds.has(entry.entryId)
      || entry.originalContent.kind !== entry.kind
      || !localPreviewPackageBodyModesV1.includes(entry.proposedBodyMode)
      || !jsonEqual(entry.actual.source, entry.proposed.source)
    ) {
      fail('BODY_INTENT_INVALID');
    }
    seenEntryIds.add(entry.entryId);
    const actualUnavailable = entry.actual.source === null
      && entry.actual.raw === null
      && entry.actual.enabled === null
      && entry.actual.normalizedContent === null
      && entry.actual.contentStatus === 'unverified';
    const proposedUnavailable = entry.proposed.source === null
      && entry.proposed.raw === null
      && entry.proposed.enabled === null
      && entry.proposed.normalizedContent === null
      && entry.proposed.contentStatus === 'unverified';
    if (actualUnavailable || proposedUnavailable) {
      if (
        !actualUnavailable
        || !proposedUnavailable
        || entry.proposedBodyMode !== 'preserve-current'
      ) {
        fail('BODY_INTENT_INVALID');
      }
      return [];
    }
    const actual = validatedNormalizedContent(entry, entry.actual);
    const proposed = validatedNormalizedContent(entry, entry.proposed);
    const valid = entry.proposedBodyMode === 'preserve-current'
      ? contentEqual(proposed, actual)
      : contentEqual(proposed, entry.originalContent);
    if (!valid) fail('BODY_INTENT_INVALID');
    return [Object.freeze({
      entryId: entry.entryId,
      kind: entry.kind,
      body: Object.freeze({ mode: entry.proposedBodyMode }),
    })];
  });
  return deepFreezeLocalPreviewValue({
    packageId: state.packageId,
    version: state.version,
    entries,
  }) as LocalPreviewPackageBodyIntentProjectionV1;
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

function changedFromActual(
  entry: LocalPreviewPackageContentEntryStateV1,
): boolean {
  if (entry.proposedBodyMode === 'preserve-current') return false;
  return !currentContentEqual(
    entry.actual.normalizedContent,
    entry.actual.contentIdentity,
    entry.proposed.normalizedContent,
    entry.proposed.contentIdentity,
  );
}

function inventoryEntryTitle(
  entry: LocalPreviewPackageContentEntryStateV1,
): string {
  if (entry.kind === 'script') return (entry.originalSource as ScriptEntryV1).name;
  return entry.kind === 'regex'
    ? (entry.originalSource as RegexEntryV1).scriptName
    : (entry.originalSource as WorldbookEntryV1).comment;
}

function projectInventoryEntry(
  entry: LocalPreviewPackageContentEntryStateV1,
): LocalPreviewPackageContentInventoryV1['entries'][number] {
  return packageContentInventoryEntrySchemaV1.parse({
    detailId: entry.entryId,
    entryId: entry.entryId,
    kind: entry.kind,
    title: inventoryEntryTitle(entry),
    actualContentStatus: entry.actual.contentStatus,
    proposedContentStatus: entry.proposed.contentStatus,
    contentChangedFromActual: changedFromActual(entry),
    actualEnabled: entry.actual.enabled,
    proposedEnabled: entry.proposed.enabled,
    defaultEnabled: entry.defaultEnabled,
    switchChangedFromActual: entry.actual.enabled !== entry.proposed.enabled,
    diagnostics: diagnostics(entry),
  });
}

/**
 * Bounded, privacy-safe inventory. It intentionally excludes raw records,
 * local source indexes, and content values; only the entry display label
 * (comment/scriptName) is surfaced for presentation.
 */
export function projectLocalPreviewPackageContentInventoryV1(
  state: LocalPreviewPackageContentStateV1,
): LocalPreviewPackageContentInventoryV1 {
  return deepFreezeLocalPreviewValue(
    localPreviewPackageContentInventorySchemaV1.parse({
      schemaVersion: 1,
      packageId: state.packageId,
      version: state.version,
      availability: state.availability,
      entries: state.entries.map(projectInventoryEntry),
    }),
  ) as LocalPreviewPackageContentInventoryV1;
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

type ContentFieldDescriptor = Readonly<{
  key:
    | typeof worldbookControlledKeys[number]
    | typeof regexControlledKeys[number]
    | typeof scriptControlledKeys[number];
  fieldId: LocalPreviewPackageContentFieldIdV1;
  label: string;
}>;

const worldbookFieldLabels = Object.freeze({
  keys: "Trigger keywords",
  secondary_keys: "Secondary keywords",
  content: "Content",
  constant: "Constant",
  selective: "Selective matching",
  insertion_order: "Insertion order",
  position: "Insertion position",
  use_regex: "Regex matching",
  extensions: "Advanced settings",
} satisfies Readonly<Record<typeof worldbookControlledKeys[number], string>>);

const regexFieldLabels = Object.freeze({
  runOnEdit: "Run on edit",
  findRegex: "Match pattern",
  trimStrings: "Trim text",
  replaceString: "Replacement content",
  placement: "Placement",
  substituteRegex: "Substitution mode",
  minDepth: "Minimum depth",
  maxDepth: "Maximum depth",
  markdownOnly: "Markdown only",
  promptOnly: "Prompt only",
} satisfies Readonly<Record<typeof regexControlledKeys[number], string>>);

const scriptFieldLabels = Object.freeze({
  name: "Name",
  content: "Script code",
  info: "Description",
  button: "Buttons",
  data: "Script variables",
  export_with: "Export options",
} satisfies Readonly<Record<typeof scriptControlledKeys[number], string>>);

function contentFieldDescriptors(
  kind: ReleaseDocumentEntryV3['type'],
): readonly ContentFieldDescriptor[] {
  if (kind === 'script') {
    return scriptControlledKeys.map((key) => Object.freeze({
      key,
      fieldId: `script.${key}` as LocalPreviewPackageContentFieldIdV1,
      label: scriptFieldLabels[key],
    }));
  }
  if (kind === 'regex') {
    return regexControlledKeys.map((key) => Object.freeze({
      key,
      fieldId: `regex.${key}` as LocalPreviewPackageContentFieldIdV1,
      label: regexFieldLabels[key],
    }));
  }
  const prefix = kind === 'character' ? 'character.worldbook' : 'worldbook';
  return worldbookControlledKeys.map((key) => Object.freeze({
    key,
    fieldId: `${prefix}.${key}` as LocalPreviewPackageContentFieldIdV1,
    label: worldbookFieldLabels[key],
  }));
}

type DetailFieldSource =
  | Readonly<{ status: 'value'; value: LocalJsonValue }>
  | Readonly<{ status: 'missing' | 'unavailable' }>;

function projectDetailFieldSource(
  raw: LocalJsonObject | null,
  key: ContentFieldDescriptor['key'],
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
  return canonicalizeJson(left.value) === canonicalizeJson(right.value);
}

function truncateUtf8(input: string, maxBytes: number): Readonly<{
  value: string;
  utf8Bytes: number;
  truncated: boolean;
}> {
  const encoder = new TextEncoder();
  const inputBytes = encoder.encode(input).byteLength;
  if (inputBytes <= maxBytes) {
    return Object.freeze({ value: input, utf8Bytes: inputBytes, truncated: false });
  }
  let value = '';
  let utf8Bytes = 0;
  for (const character of input) {
    const characterBytes = encoder.encode(character).byteLength;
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
 * (comment/scriptName) is surfaced, via the shared inventory projection.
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
  const fields = contentFieldDescriptors(entry.kind).map((descriptor) => {
    const originalValues = entry.originalContent.value as unknown as Readonly<
      Record<string, LocalJsonValue>
    >;
    const originalValue = originalValues[descriptor.key];
    if (originalValue === undefined) fail('RELEASE_IDENTITY_MISMATCH');
    const originalSource: DetailFieldSource = Object.freeze({
      status: 'value',
      value: originalValue as LocalJsonValue,
    });
    // Script values are shown whole so replaced `data` keys stay visible.
    const blueprint = entry.kind === 'script' ? null : originalValue;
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
    const field = {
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
    return packageContentFieldDetailSchemaV1.parse(field);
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
