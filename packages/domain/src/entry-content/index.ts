import { imageSchemaV2 } from '@daoyuan/content/images';
import {
  parseWorkshopEntryPatchPointer,
  workshopBuiltinEntryIdKind,
  workshopEntryPatchOperationSchema,
  workshopEntryPatchSchema,
  workshopEntryPatchTargetSchema,
  DAOYUAN_CORE_ID,
  WORKSHOP_ENTRY_PATCH_LIMITS,
  type WorkshopEntryPatchJson,
  type WorkshopEntryPatchOperation,
} from '@daoyuan/domain/entry-patch';
import { entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import { z } from 'zod';

import {
  draftCharacterEntrySchemaV1,
  draftRegexEntrySchemaV1,
  draftScriptEntrySchemaV1,
  draftWorldbookEntitySchemaV1,
} from '@daoyuan/domain/entry-content/draft-content';
import {
  characterEntrySchemaV1,
  characterInjectionSchema,
  characterEntrySchemaV3,
  publishedWorldbookEntitySchemaV1,
  regexEntrySchemaV1,
  scriptEntrySchemaV1,
  worldbookEntitySchemaV1,
} from '@daoyuan/domain/entry-content/kind-content';
import {
  WORKSHOP_ENTRY_KIND_FACTS,
  type WorkshopEntityEntryKind,
  type WorkshopEntryKind,
  type WorkshopInstallableEntryKind,
} from '@daoyuan/domain/entry-content/kinds';

/**
 * The entry-content lineage. Each version freezes its kinds, their released
 * and Draft content schemas and their orderings. Lineages that carry entries
 * record the version in the bytes (`contentVersion`) and validate entries with
 * that version, so a new kind or field is a new version here and no carrier
 * version changes. V2 adds scripts and V3 adds character injection switches.
 * V4 gives every entry an `operation`: `add` creates a physical entry from its
 * content, as every entry of V1–V3 does, and `replace` patches an existing
 * built-in or package entry in place.
 */
export const WORKSHOP_ENTRY_CONTENT_VERSIONS = Object.freeze([1, 2, 3, 4] as const);
export type WorkshopEntryContentVersion = typeof WORKSHOP_ENTRY_CONTENT_VERSIONS[number];
export const CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION = 4 as const;

/** The operations an entry of an operation-bearing version may declare. */
export const WORKSHOP_ENTRY_OPERATIONS = Object.freeze(['add', 'replace'] as const);
export type WorkshopEntryOperation = typeof WORKSHOP_ENTRY_OPERATIONS[number];

/** The first version whose entries state their `operation`. */
const FIRST_ENTRY_OPERATION_VERSION = 4;
/** Versions whose entries state their `operation`; earlier entries are all additions. */
export type WorkshopEntryOperationVersion = Exclude<WorkshopEntryContentVersion, 1 | 2 | 3>;

/** Whether entries of a version state their `operation`. */
export function workshopEntryContentVersionHasOperations(
  version: WorkshopEntryContentVersion,
): version is WorkshopEntryOperationVersion {
  return version >= FIRST_ENTRY_OPERATION_VERSION;
}

const releasedContentV1 = Object.freeze({
  worldbook: worldbookEntitySchemaV1,
  character: characterEntrySchemaV1,
  regex: regexEntrySchemaV1,
});
const draftContentV1 = Object.freeze({
  worldbook: draftWorldbookEntitySchemaV1,
  character: draftCharacterEntrySchemaV1,
  regex: draftRegexEntrySchemaV1,
});
// Published bodies are the released ones with resolved image URLs.
const publishedContentV1 = Object.freeze({
  worldbook: publishedWorldbookEntitySchemaV1,
  character: publishedWorldbookEntitySchemaV1,
  regex: regexEntrySchemaV1,
});
const releasedContentV2 = Object.freeze({ ...releasedContentV1, script: scriptEntrySchemaV1 });
const draftContentV2 = Object.freeze({ ...draftContentV1, script: draftScriptEntrySchemaV1 });
const publishedContentV2 = Object.freeze({ ...publishedContentV1, script: scriptEntrySchemaV1 });

const characterFieldsV3 = { injection: characterInjectionSchema.optional() };
const releasedContentV3 = Object.freeze({ ...releasedContentV2, character: characterEntrySchemaV3 });
const draftContentV3 = Object.freeze({ ...draftContentV2, character: draftCharacterEntrySchemaV1.extend(characterFieldsV3) });
const publishedContentV3 = Object.freeze({
  ...publishedContentV2,
  character: publishedWorldbookEntitySchemaV1.extend(characterFieldsV3),
});
const WORKSHOP_ENTRY_CONTENT = Object.freeze({
  1: Object.freeze({
    released: releasedContentV1,
    draft: draftContentV1,
    published: publishedContentV1,
    orderingKeys: Object.freeze(['worldbookOrder', 'regexOrder'] as const),
  }),
  2: Object.freeze({
    released: releasedContentV2,
    draft: draftContentV2,
    published: publishedContentV2,
    orderingKeys: Object.freeze(['worldbookOrder', 'regexOrder', 'scriptOrder'] as const),
  }),
  3: Object.freeze({
    released: releasedContentV3,
    draft: draftContentV3,
    published: publishedContentV3,
    orderingKeys: Object.freeze(['worldbookOrder', 'regexOrder', 'scriptOrder'] as const),
  }),
  // V4 keeps the V3 bodies; what changes is the entry around them.
  4: Object.freeze({
    released: releasedContentV3,
    draft: draftContentV3,
    published: publishedContentV3,
    orderingKeys: Object.freeze(['worldbookOrder', 'regexOrder', 'scriptOrder'] as const),
  }),
});

type EntryContentVersions = typeof WORKSHOP_ENTRY_CONTENT;
/** Draft (incomplete), released (submitted) and published (signed, image URLs) bodies. */
export type WorkshopEntryContentForm = 'released' | 'draft' | 'published';
type ContentMap<V extends WorkshopEntryContentVersion, F extends WorkshopEntryContentForm> =
  EntryContentVersions[V][F];
// Per-version types distribute over a union of versions, so a schema built for
// every version (`byWorkshopEntryContentVersion`) admits each version's kinds.
export type WorkshopEntryKindAt<V extends WorkshopEntryContentVersion> =
  V extends WorkshopEntryContentVersion ? keyof ContentMap<V, 'released'> & WorkshopEntryKind : never;
export type WorkshopEntryOrderingKeyAt<V extends WorkshopEntryContentVersion> =
  EntryContentVersions[V]['orderingKeys'][number];

type EntryMember<Kind extends string, Content, Extra extends z.ZodRawShape> =
  z.ZodObject<{ type: z.ZodLiteral<Kind>; content: Content & z.ZodType } & Extra, z.core.$strict>;

/** An operation-bearing addition: the body of V1–V3 beside `operation: 'add'`. */
type AddedEntryMember<Kind extends string, Content, Extra extends z.ZodRawShape> =
  z.ZodObject<
    { type: z.ZodLiteral<Kind>; operation: z.ZodLiteral<'add'>; content: Content & z.ZodType } & Extra,
    z.core.$strict
  >;

type EntryPatchSchema<F extends WorkshopEntryContentForm> =
  F extends 'draft' ? typeof draftEntryPatchSchema : typeof workshopEntryPatchSchema;

/** A replacement: the target's stable identity and the ordered patch, instead of a body. */
type ReplacementEntryMember<
  Kind extends string,
  F extends WorkshopEntryContentForm,
  ReplaceExtra extends z.ZodRawShape,
> = z.ZodObject<
  {
    type: z.ZodLiteral<Kind>;
    operation: z.ZodLiteral<'replace'>;
    target: typeof workshopEntryPatchTargetSchema;
    patch: EntryPatchSchema<F>;
  } & ReplaceExtra,
  z.core.$strict
>;

type EntryMembers<
  V extends WorkshopEntryContentVersion,
  F extends WorkshopEntryContentForm,
  Extra extends z.ZodRawShape,
  ReplaceExtra extends z.ZodRawShape,
> = V extends WorkshopEntryOperationVersion ? {
  [Kind in keyof ContentMap<V, F> & string]:
    | AddedEntryMember<Kind, ContentMap<V, F>[Kind], Extra>
    | ReplacementEntryMember<Kind, F, ReplaceExtra>
}[keyof ContentMap<V, F> & string] : V extends WorkshopEntryContentVersion ? {
  [Kind in keyof ContentMap<V, F> & string]: EntryMember<Kind, ContentMap<V, F>[Kind], Extra>
}[keyof ContentMap<V, F> & string] : never;

type ReferenceMembers<
  V extends WorkshopEntryContentVersion,
  Shape extends z.ZodRawShape,
  ReplaceShape extends z.ZodRawShape,
> = V extends WorkshopEntryOperationVersion ? {
  [Kind in WorkshopEntryKindAt<V>]:
    | z.ZodObject<{ type: z.ZodLiteral<Kind>; operation: z.ZodLiteral<'add'> } & Shape, z.core.$strict>
    | z.ZodObject<{ type: z.ZodLiteral<Kind>; operation: z.ZodLiteral<'replace'> } & ReplaceShape, z.core.$strict>
}[WorkshopEntryKindAt<V>] : V extends WorkshopEntryContentVersion ? {
  [Kind in WorkshopEntryKindAt<V>]: z.ZodObject<{ type: z.ZodLiteral<Kind> } & Shape, z.core.$strict>
}[WorkshopEntryKindAt<V>] : never;

export type WorkshopEntryReferenceUnion<
  V extends WorkshopEntryContentVersion,
  Shape extends z.ZodRawShape,
  ReplaceShape extends z.ZodRawShape = Record<never, never>,
> = z.ZodDiscriminatedUnion<
  [ReferenceMembers<V, Shape, ReplaceShape>, ...ReferenceMembers<V, Shape, ReplaceShape>[]],
  'type'
>;

export type WorkshopEntryUnion<
  V extends WorkshopEntryContentVersion,
  F extends WorkshopEntryContentForm,
  Extra extends z.ZodRawShape = Record<never, never>,
  ReplaceExtra extends z.ZodRawShape = Record<never, never>,
> = z.ZodDiscriminatedUnion<
  [EntryMembers<V, F, Extra, ReplaceExtra>, ...EntryMembers<V, F, Extra, ReplaceExtra>[]],
  'type'
>;

/**
 * An incomplete Draft may hold a replacement the author has not edited yet,
 * so its patch may be empty; submission requires at least one operation.
 */
const draftEntryPatchSchema = z.array(workshopEntryPatchOperationSchema)
  .max(WORKSHOP_ENTRY_PATCH_LIMITS.operations);

function entryPatchSchema<F extends WorkshopEntryContentForm>(form: F): EntryPatchSchema<F> {
  return (form === 'draft' ? draftEntryPatchSchema : workshopEntryPatchSchema) as EntryPatchSchema<F>;
}

/**
 * A built-in entry ID names its kind, so a replacement of a `daoyuan.core`
 * entry is checked against its own `type` here. A package target's kind is
 * known only from the exact selected release, where resolution checks it.
 */
function addReplacementTargetKindIssues(
  entry: Readonly<{ type: string; target: Readonly<{ packageId: string; entryId: string }> }>,
  context: z.RefinementCtx,
): void {
  if (entry.target.packageId !== DAOYUAN_CORE_ID) return;
  const kind = workshopBuiltinEntryIdKind(entry.target.entryId);
  if (kind !== null && kind !== entry.type) {
    context.addIssue({
      code: 'custom',
      path: ['target', 'entryId'],
      message: 'A replacement must target an entry of its own type',
    });
  }
}

/**
 * The replacement member of one kind and form, for carriers that compose
 * their own additions, such as authoring carriers whose Regex and script
 * additions are resource references.
 */
export function workshopReplacementEntrySchema(
  kind: string,
  form: WorkshopEntryContentForm,
  replaceExtra?: z.ZodRawShape,
) {
  return z.strictObject({
    type: z.literal(kind),
    operation: z.literal('replace'),
    target: workshopEntryPatchTargetSchema,
    patch: entryPatchSchema(form),
    ...replaceExtra,
  }).superRefine(addReplacementTargetKindIssues);
}

/** The body schema of one kind in one form at a version. */
export function workshopEntryContentSchemaAt<
  V extends WorkshopEntryContentVersion,
  F extends WorkshopEntryContentForm,
  K extends keyof ContentMap<V, F>,
>(version: V, form: F, kind: K): ContentMap<V, F>[K] {
  return (WORKSHOP_ENTRY_CONTENT[version][form] as ContentMap<V, F>)[kind];
}

export function workshopPublishedEntrySchemaAt(version: WorkshopEntryContentVersion, kind: WorkshopEntryKind) {
  if (version === 1) return kind === 'script' ? z.never() : publishedContentV1[kind];
  return WORKSHOP_ENTRY_CONTENT[version].published[kind];
}

/** The kinds a frozen version admits. */
export function workshopEntryKindsAt<V extends WorkshopEntryContentVersion>(
  version: V,
): readonly WorkshopEntryKindAt<V>[] {
  return Object.keys(WORKSHOP_ENTRY_CONTENT[version].released) as WorkshopEntryKindAt<V>[];
}

/** The entry orderings a frozen version has, in signed inventory order. */
export function workshopEntryOrderingKeysAt<V extends WorkshopEntryContentVersion>(
  version: V,
): EntryContentVersions[V]['orderingKeys'] {
  return WORKSHOP_ENTRY_CONTENT[version].orderingKeys;
}

/**
 * Entries of one frozen version and form. V1–V3 entries are `{ type, content,
 * ...extra }`. From V4 an entry states its operation: `{ type, operation:
 * 'add', content, ...extra }` or `{ type, operation: 'replace', target, patch,
 * ...replaceExtra }`. `extra` is the carrier's own fields of an addition, such
 * as a ReleaseDocument's restated default switch; a replacement has no body
 * and no switch of its own, so it takes `replaceExtra` instead.
 */
export function workshopEntryUnion<
  V extends WorkshopEntryContentVersion,
  F extends WorkshopEntryContentForm,
  Extra extends z.ZodRawShape = Record<never, never>,
  ReplaceExtra extends z.ZodRawShape = Record<never, never>,
>(version: V, form: F, extra?: Extra, replaceExtra?: ReplaceExtra): WorkshopEntryUnion<V, F, Extra, ReplaceExtra> {
  const content = WORKSHOP_ENTRY_CONTENT[version][form] as Readonly<Record<string, z.ZodType>>;
  const members = Object.entries(content).map(([kind, schema]) => (
    workshopEntryContentVersionHasOperations(version)
      ? z.discriminatedUnion('operation', [
          z.strictObject({ type: z.literal(kind), operation: z.literal('add'), content: schema, ...extra }),
          workshopReplacementEntrySchema(kind, form, replaceExtra),
        ])
      : z.strictObject({ type: z.literal(kind), content: schema, ...extra })
  ));
  return z.discriminatedUnion('type', members as unknown as [z.ZodObject, ...z.ZodObject[]]) as unknown as
    WorkshopEntryUnion<V, F, Extra, ReplaceExtra>;
}

export type WorkshopTaggedEntryUnion<
  F extends WorkshopEntryContentForm,
  Extra extends z.ZodRawShape = Record<never, never>,
> = z.ZodDiscriminatedUnion<{
  [V in WorkshopEntryContentVersion]: WorkshopEntryUnion<
    V,
    F,
    Extra & { contentVersion: z.ZodLiteral<V> },
    Extra & { contentVersion: z.ZodLiteral<V> }
  >
}[WorkshopEntryContentVersion][], 'contentVersion'>;

/**
 * One entry that carries its own tag, `{ contentVersion, type, ...entry,
 * ...extra }`, for carriers that hold a single entry outside a tagged
 * collection, such as a Draft entry slice or an HTTP entry body.
 */
export function workshopTaggedEntryUnion<
  F extends WorkshopEntryContentForm,
  Extra extends z.ZodRawShape = Record<never, never>,
>(form: F, extra?: Extra): WorkshopTaggedEntryUnion<F, Extra> {
  const members = WORKSHOP_ENTRY_CONTENT_VERSIONS.map((version) => {
    const tagged = { ...extra, contentVersion: z.literal(version) };
    return workshopEntryUnion(version, form, tagged, tagged);
  });
  return z.discriminatedUnion('contentVersion', members as unknown as [z.ZodObject, ...z.ZodObject[]]) as unknown as
    WorkshopTaggedEntryUnion<F, Extra>;
}

/**
 * The latest version that changed a native body. Versions with operations
 * change the entry around a body, never the body, so a stored body keeps the
 * tag of its body vocabulary and its canonical bytes.
 */
export const CURRENT_WORKSHOP_ENTRY_BODY_VERSION = 3 as const;
export type WorkshopEntryBodyVersion = Exclude<WorkshopEntryContentVersion, WorkshopEntryOperationVersion>;

/** The body vocabulary the entries of a version use. */
export function workshopEntryBodyVersion(version: WorkshopEntryContentVersion): WorkshopEntryBodyVersion {
  return Math.min(version, CURRENT_WORKSHOP_ENTRY_BODY_VERSION) as WorkshopEntryBodyVersion;
}

export type WorkshopTaggedEntryBodyUnion<F extends WorkshopEntryContentForm> = z.ZodDiscriminatedUnion<{
  [V in WorkshopEntryBodyVersion]: WorkshopEntryUnion<V, F, { contentVersion: z.ZodLiteral<V> }>
}[WorkshopEntryBodyVersion][], 'contentVersion'>;

/**
 * One native body that carries its own tag, `{ contentVersion, type, content
 * }`, for carriers that store a body apart from its entry, such as a Regex or
 * script resource. It admits the body vocabularies only.
 */
export function workshopTaggedEntryBodyUnion<F extends WorkshopEntryContentForm>(
  form: F,
): WorkshopTaggedEntryBodyUnion<F> {
  const members = WORKSHOP_ENTRY_CONTENT_VERSIONS
    .filter((version) => !workshopEntryContentVersionHasOperations(version))
    .map((version) => workshopEntryUnion(version, form, { contentVersion: z.literal(version) }));
  return z.discriminatedUnion('contentVersion', members as unknown as [z.ZodObject, ...z.ZodObject[]]) as unknown as
    WorkshopTaggedEntryBodyUnion<F>;
}

/**
 * Kind references of one frozen version, for carriers that index entries
 * without their content, such as a `.dymod` Manifest: `{ type,
 * ...member(kind) }`, and from V4 `{ type, operation: 'add', ...member(kind) }`
 * or `{ type, operation: 'replace', ...replaceMember(kind) }`. The callbacks
 * supply the carrier's per-entry fields, which may depend on the kind's facts.
 */
export function workshopEntryReferenceUnion<
  V extends WorkshopEntryContentVersion,
  Shape extends z.ZodRawShape,
  ReplaceShape extends z.ZodRawShape = Record<never, never>,
>(
  version: V,
  member: (kind: WorkshopEntryKindAt<V>) => Shape,
  replaceMember?: (kind: WorkshopEntryKindAt<V>) => ReplaceShape,
): WorkshopEntryReferenceUnion<V, Shape, ReplaceShape> {
  const members = workshopEntryKindsAt(version).map((kind) => (
    workshopEntryContentVersionHasOperations(version)
      ? z.discriminatedUnion('operation', [
          z.strictObject({ type: z.literal(kind), operation: z.literal('add'), ...member(kind) }),
          z.strictObject({ type: z.literal(kind), operation: z.literal('replace'), ...replaceMember?.(kind) }),
        ])
      : z.strictObject({ type: z.literal(kind), ...member(kind) })
  ));
  return z.discriminatedUnion('type', members as unknown as [z.ZodObject, ...z.ZodObject[]]) as unknown as
    WorkshopEntryReferenceUnion<V, Shape, ReplaceShape>;
}

/** The kind enum of one frozen version, for carriers that only name kinds. */
export function workshopEntryKindSchemaAt<V extends WorkshopEntryContentVersion>(version: V) {
  return z.enum(workshopEntryKindsAt(version) as [WorkshopEntryKindAt<V>, ...WorkshopEntryKindAt<V>[]]);
}

export type WorkshopInstallableEntryKindAt<V extends WorkshopEntryContentVersion> =
  WorkshopEntryKindAt<V> & WorkshopInstallableEntryKind;

/** The kinds of one frozen version that the Tavern host installs. */
export function installableWorkshopEntryKindsAt<V extends WorkshopEntryContentVersion>(
  version: V,
): readonly WorkshopInstallableEntryKindAt<V>[] {
  return workshopEntryKindsAt(version).filter((kind) => WORKSHOP_ENTRY_KIND_FACTS[kind].installable) as
    WorkshopInstallableEntryKindAt<V>[];
}

/** The installable kind enum of one frozen version, for host-ABI carriers such as apply plans. */
export function installableWorkshopEntryKindSchemaAt<V extends WorkshopEntryContentVersion>(version: V) {
  return z.enum(installableWorkshopEntryKindsAt(version) as
    [WorkshopInstallableEntryKindAt<V>, ...WorkshopInstallableEntryKindAt<V>[]]);
}

export type WorkshopEntityEntryKindAt<V extends WorkshopEntryContentVersion> =
  WorkshopEntryKindAt<V> & WorkshopEntityEntryKind;

/** The kinds of one frozen version that share the entity body, in vocabulary order. */
export function workshopEntityEntryKindsAt<V extends WorkshopEntryContentVersion>(
  version: V,
): readonly WorkshopEntityEntryKindAt<V>[] {
  return workshopEntryKindsAt(version).filter((kind) => WORKSHOP_ENTRY_KIND_FACTS[kind].entity) as
    WorkshopEntityEntryKindAt<V>[];
}

/** The entity kind enum of one frozen version, for carriers that name only Worldbook and Character entries. */
export function workshopEntityEntryKindSchemaAt<V extends WorkshopEntryContentVersion>(version: V) {
  return z.enum(workshopEntityEntryKindsAt(version) as
    [WorkshopEntityEntryKindAt<V>, ...WorkshopEntityEntryKindAt<V>[]]);
}

export type WorkshopEntryOrderGroupAt<V extends WorkshopEntryContentVersion> =
  typeof WORKSHOP_ENTRY_KIND_FACTS[WorkshopEntryKindAt<V>]['orderGroup'];

/** Release order groups of one frozen version, in signed inventory order. */
export function workshopEntryOrderGroupsAt<V extends WorkshopEntryContentVersion>(
  version: V,
): readonly WorkshopEntryOrderGroupAt<V>[] {
  return [...new Set(workshopEntryKindsAt(version).map((kind) => WORKSHOP_ENTRY_KIND_FACTS[kind].orderGroup))] as
    WorkshopEntryOrderGroupAt<V>[];
}

/** The order-group enum of one frozen version, for carriers that index release entries. */
export function workshopEntryOrderGroupSchemaAt<V extends WorkshopEntryContentVersion>(version: V) {
  return z.enum(workshopEntryOrderGroupsAt(version) as [WorkshopEntryOrderGroupAt<V>, ...WorkshopEntryOrderGroupAt<V>[]]);
}

/** `{ worldbookOrder, regexOrder, … }` ordering fields of one frozen version. */
export function workshopEntryOrderingShapeAt<V extends WorkshopEntryContentVersion>(
  version: V,
): { [Key in WorkshopEntryOrderingKeyAt<V>]: z.ZodArray<typeof entryIdSchema> } {
  return Object.fromEntries(
    workshopEntryOrderingKeysAt(version).map((key) => [key, z.array(entryIdSchema)]),
  ) as { [Key in WorkshopEntryOrderingKeyAt<V>]: z.ZodArray<typeof entryIdSchema> };
}

/** `{ [kind]: schema }` over the kinds of one frozen version, for carriers that count entries by kind. */
export function workshopEntryKindShapeAt<V extends WorkshopEntryContentVersion, Schema extends z.ZodType>(
  version: V,
  schema: Schema,
): { [Kind in WorkshopEntryKindAt<V>]: Schema } {
  return Object.fromEntries(workshopEntryKindsAt(version).map((kind) => [kind, schema])) as
    { [Kind in WorkshopEntryKindAt<V>]: Schema };
}

/**
 * One carrier schema per entry-content version, discriminated by
 * `contentVersion`. This is the only open reference a frozen carrier version
 * makes: every member is a frozen entry-content version, and readers that do
 * not know a tag reject it.
 */
export function byWorkshopEntryContentVersion<Schema extends z.ZodObject>(
  build: (version: WorkshopEntryContentVersion) => Schema,
): z.ZodDiscriminatedUnion<Schema[], 'contentVersion'> {
  const members = WORKSHOP_ENTRY_CONTENT_VERSIONS.map(build);
  return z.discriminatedUnion('contentVersion', members as [Schema, ...Schema[]]);
}

/**
 * `byWorkshopEntryContentVersion` read at the current version: current content
 * is validated once by `current`, older content by its frozen member and then,
 * upgraded, by `current`.
 */
export function byWorkshopEntryContentVersionAsCurrent<Current extends z.ZodObject, Frozen extends z.ZodObject>(
  build: (version: WorkshopEntryContentVersion) => Frozen,
  current: Current,
  upgrade: (frozen: z.output<Frozen>) => unknown,
): z.ZodType<z.output<Current>> {
  const members = WORKSHOP_ENTRY_CONTENT_VERSIONS.map((version) => (
    version === CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION ? current : build(version).transform(upgrade).pipe(current)
  ));
  return z.discriminatedUnion('contentVersion', members as unknown as [Current, ...Current[]]);
}

/**
 * Entries read at the current version: an entry of V1–V3 states no operation
 * and is an addition under its own package identity. A historical entry never
 * becomes a replacement, whatever its name, ID or body resembles.
 */
export function withWorkshopEntryOperations<Entry extends object>(
  entries: Readonly<Record<string, Entry>>,
): Record<string, Entry extends Readonly<{ operation: WorkshopEntryOperation }> ? Entry : Entry & { operation: 'add' }> {
  return Object.fromEntries(Object.entries(entries).map(([entryId, entry]) => [
    entryId,
    'operation' in entry ? entry : { ...entry, operation: 'add' },
  ])) as never;
}

/**
 * Projects current entries to a version, or returns null when that version
 * cannot hold them: a version without operations holds only additions, which
 * it states without the field.
 */
export function lowerWorkshopEntryOperations<Entry extends Readonly<{ operation?: WorkshopEntryOperation }>>(
  entries: Readonly<Record<string, Entry>>,
  version: WorkshopEntryContentVersion,
): Record<string, unknown> | null {
  if (workshopEntryContentVersionHasOperations(version)) return { ...entries };
  const lowered: Record<string, unknown> = {};
  for (const [entryId, entry] of Object.entries(entries)) {
    if (entry.operation === 'replace') return null;
    const { operation: _operation, ...addition } = entry;
    lowered[entryId] = addition;
  }
  return lowered;
}

/** Content of an older entry-content version, read at the current one. */
export function atCurrentWorkshopEntryContentVersion<
  Data extends Readonly<{ ordering: object; entries?: Readonly<Record<string, object>> }>,
>(data: Data) {
  return {
    ...data,
    ...(data.entries === undefined ? {} : { entries: withWorkshopEntryOperations(data.entries) }),
    contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
    ordering: normalizeWorkshopEntryOrdering(data.ordering),
  };
}

/** Schema of the in-band tag over the reader range. */
export const workshopEntryContentVersionSchema = z.union(
  WORKSHOP_ENTRY_CONTENT_VERSIONS.map((version) => z.literal(version)) as unknown as
    [z.ZodLiteral<WorkshopEntryContentVersion>, ...z.ZodLiteral<WorkshopEntryContentVersion>[]],
);

/**
 * Lowest vocabulary that represents the entries: a replacement needs the
 * first version with operations, authored character switches V3, and every
 * other entry the version that introduced its kind.
 */
export function lowestWorkshopEntryContentVersion(
  entries: Iterable<Readonly<{ type: WorkshopEntryKind; operation?: WorkshopEntryOperation; content?: unknown }>>,
): WorkshopEntryContentVersion {
  let version: WorkshopEntryContentVersion = 1;
  for (const { type, operation, content } of entries) {
    if (operation === 'replace') return FIRST_ENTRY_OPERATION_VERSION;
    const introduced = type === 'character' && typeof content === 'object' && content !== null && 'injection' in content
      ? 3
      : WORKSHOP_ENTRY_KIND_FACTS[type].introducedIn;
    version = Math.max(version, introduced) as WorkshopEntryContentVersion;
  }
  return version;
}

/**
 * Normalizes the orderings of an older version to the current one: orderings a
 * version did not have are empty, because it could not contain their kinds.
 */
export function normalizeWorkshopEntryOrdering<Ordering extends object>(
  ordering: Ordering,
): Ordering & { [Key in WorkshopEntryOrderingKeyAt<typeof CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION>]: string[] } {
  const missing = Object.fromEntries(
    workshopEntryOrderingKeysAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION)
      .filter((key) => !(key in ordering))
      .map((key) => [key, []]),
  );
  return { ...ordering, ...missing } as Ordering
    & { [Key in WorkshopEntryOrderingKeyAt<typeof CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION>]: string[] };
}

/**
 * Projects current orderings to an older version, or returns null when an
 * ordering that version lacks is not empty.
 */
export function lowerWorkshopEntryOrdering<Ordering extends Readonly<Record<string, unknown>>>(
  ordering: Ordering,
  version: WorkshopEntryContentVersion,
): Ordering | null {
  const kept = new Set<string>(workshopEntryOrderingKeysAt(version));
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(ordering)) {
    const isEntryOrdering = (workshopEntryOrderingKeysAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION) as readonly string[])
      .includes(key);
    if (!isEntryOrdering || kept.has(key)) {
      result[key] = value;
    } else if (!Array.isArray(value) || value.length > 0) {
      return null;
    }
  }
  return result as Ordering;
}

/**
 * Exact-permutation check binding each ordering of `version` to the additions
 * of its kinds. A replacement has no physical entry of its own and therefore
 * no ordering slot: its target keeps the placement its owner gave it.
 */
export function addWorkshopEntryOrderingIssues(
  version: WorkshopEntryContentVersion,
  entries: Readonly<Record<string, Readonly<{ type: WorkshopEntryKind; operation?: WorkshopEntryOperation }>>>,
  ordering: Readonly<Partial<Record<string, readonly string[]>>>,
  context: z.RefinementCtx,
  path: readonly (string | number)[] = ['ordering'],
): void {
  for (const key of workshopEntryOrderingKeysAt(version)) {
    const expected = Object.entries(entries)
      .filter(([, entry]) => entry.operation !== 'replace' && WORKSHOP_ENTRY_KIND_FACTS[entry.type].orderingKey === key)
      .map(([entryId]) => entryId);
    addExactPermutationIssues(ordering[key] ?? [], expected, [...path, key], context);
  }
}

/**
 * A replacement patches an entry of another owner, which its package depends
 * on directly: `daoyuan.core` or the target's Mod or DLC. A transitive path
 * and the package itself are no substitute. Every carrier that states both
 * the relations and the entries of one release applies this.
 */
export function addWorkshopReplacementOwnerIssues(
  release: Readonly<{
    packageId: string;
    dependencies: Readonly<Record<string, unknown>>;
    entries: Readonly<Record<string, Readonly<{
      operation?: WorkshopEntryOperation;
      target?: Readonly<{ packageId: string }>;
    }>>>;
  }>,
  context: z.RefinementCtx,
  path: readonly (string | number)[] = ['entries'],
): void {
  for (const [entryId, entry] of Object.entries(release.entries)) {
    if (entry.operation !== 'replace' || entry.target === undefined) continue;
    const owner = entry.target.packageId;
    if (owner === release.packageId) {
      context.addIssue({
        code: 'custom',
        path: [...path, entryId, 'target', 'packageId'],
        message: 'A replacement cannot target an entry of its own package',
      });
    } else if (!Object.hasOwn(release.dependencies, owner)) {
      context.addIssue({
        code: 'custom',
        path: [...path, entryId, 'target', 'packageId'],
        message: 'A replacement requires a direct dependency on its target owner',
      });
    }
  }
}

/** Shared exact-permutation refinement for orderings of managed content. */
export function addExactPermutationIssues(
  actual: readonly string[],
  expected: readonly string[],
  path: readonly (string | number)[],
  context: z.RefinementCtx,
): void {
  const actualSet = new Set(actual);
  const expectedSet = new Set(expected);
  if (actualSet.size !== actual.length) {
    context.addIssue({
      code: 'custom',
      path: [...path],
      message: 'Ordering values must be unique',
    });
  }
  if (
    actualSet.size !== expectedSet.size
    || [...actualSet].some((value) => !expectedSet.has(value))
  ) {
    context.addIssue({
      code: 'custom',
      path: [...path],
      message: 'Ordering must be an exact permutation of its managed content',
    });
  }
}

/**
 * An image a patch may leave in an entity: one the target already published,
 * which keeps its owner's URL and provenance, or one of the declaring
 * package's own assets, which publication resolves to its URL.
 */
const authoredPatchImageSchema = z.union([
  imageSchemaV2,
  releasedContentV1.worldbook.shape.images.element,
]);

// Registered Helper scripts can have CRLF. Validate their text without
// rewriting it: restoration and the source binding cover the exact bytes.
export const replacementScriptContentSchema = scriptEntrySchemaV1.extend({
  content: z.string().refine(text => scriptEntrySchemaV1.shape.content.safeParse(text.replaceAll('\r\n', '\n')).success),
});

/**
 * The content a target must be after its patches: the published body of its
 * kind. `authored` is that body before publication resolves the declaring
 * package's new assets, so its images may still name an asset. Authoring and
 * review evaluate a patch against `authored`; preview, Tavern preflight and
 * restoration against `published`.
 */
export function workshopPatchedEntryContentSchemaAt(
  version: WorkshopEntryContentVersion,
  kind: WorkshopEntryKind,
  form: 'authored' | 'published',
): z.ZodType {
  const published = workshopPublishedEntrySchemaAt(version, kind);
  if (kind === 'script') return replacementScriptContentSchema;
  if (form === 'published' || !WORKSHOP_ENTRY_KIND_FACTS[kind].entity) return published;
  return (published as typeof publishedWorldbookEntitySchemaV1).extend({ images: z.array(authoredPatchImageSchema) });
}

type PatchImage = { [key: string]: WorkshopEntryPatchJson };

function isPatchImage(value: WorkshopEntryPatchJson): value is PatchImage {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The images an operation's value holds, wherever the operation points: at
 * the whole entity, at its image list or at one image. Deeper paths hold an
 * image's own fields, never an image.
 */
function mapPatchValueImages(
  path: string,
  value: WorkshopEntryPatchJson,
  mapImage: (image: PatchImage) => WorkshopEntryPatchJson,
): WorkshopEntryPatchJson {
  const mapList = (list: WorkshopEntryPatchJson): WorkshopEntryPatchJson => (
    Array.isArray(list) ? list.map((image) => (isPatchImage(image) ? mapImage(image) : image)) : list
  );
  const tokens = parseWorkshopEntryPatchPointer(path) ?? [];
  if (tokens.length === 0) {
    return isPatchImage(value) && 'images' in value ? { ...value, images: mapList(value.images!) } : value;
  }
  if (tokens[0] !== 'images') return value;
  if (tokens.length === 1) return mapList(value);
  return tokens.length === 2 && isPatchImage(value) ? mapImage(value) : value;
}

/**
 * A patch with every image its values hold replaced by `mapImage`. Publication
 * resolves the declaring package's assets to their URLs through it; images
 * that already name a URL are the target's own and pass through unchanged.
 * Only Worldbook and Character content has images.
 */
export function mapWorkshopEntryPatchImages(
  patch: readonly WorkshopEntryPatchOperation[],
  mapImage: (image: Readonly<Record<string, WorkshopEntryPatchJson>>) => WorkshopEntryPatchJson,
): WorkshopEntryPatchOperation[] {
  return patch.map((operation) => {
    if (!('value' in operation)) return operation;
    const tokens = parseWorkshopEntryPatchPointer(operation.path);
    const field = tokens?.[2];
    if (tokens?.length === 3 && tokens[0] === 'images' && (field === 'assetId' || field === 'url')) {
      const mapped = mapImage({ [field]: operation.value });
      if (!isPatchImage(mapped)) return operation;
      const key = 'url' in mapped ? 'url' : field;
      return { ...operation, path: `/images/${tokens[1]}/${key}`, value: mapped[key]! };
    }
    return { ...operation, value: mapPatchValueImages(operation.path, operation.value, mapImage) };
  });
}

/** The declaring package's assets that an authored patch names, in document order. */
export function workshopEntryPatchAssetIds(patch: readonly WorkshopEntryPatchOperation[]): string[] {
  const assetIds: string[] = [];
  mapWorkshopEntryPatchImages(patch, (image) => {
    if (typeof image.assetId === 'string') assetIds.push(image.assetId);
    return image;
  });
  return assetIds;
}

/**
 * Check provenance on the independently evaluated body, so copies and moves
 * are judged by the resource they retain. Metadata and position may change.
 */
export function authoredPatchImageFailure(
  original: WorkshopEntryPatchJson,
  result: WorkshopEntryPatchJson,
  patch: readonly WorkshopEntryPatchOperation[],
  assetIds: ReadonlySet<string>,
) {
  if (!isPatchImage(result) || !Array.isArray(result.images)) return null;
  const originals = isPatchImage(original) && Array.isArray(original.images) ? original.images : [];
  const urls = new Set(originals.flatMap(image => isPatchImage(image) && typeof image.url === 'string' ? [image.url] : []));
  for (const [index, image] of result.images.entries()) {
    const pointer = `/images/${index}`;
    if (isPatchImage(image) && typeof image.assetId === 'string') {
      if (!assetIds.has(image.assetId)) return { reason: 'asset-missing', pointer, assetId: image.assetId } as const;
    } else if (!isPatchImage(image) || typeof image.url !== 'string' || !urls.has(image.url)) {
      return { reason: 'image-provenance', pointer } as const;
    }
  }
  for (const assetId of workshopEntryPatchAssetIds(patch)) {
    if (!assetIds.has(assetId)) return { reason: 'asset-missing', pointer: '', assetId } as const;
  }
  return null;
}

/** Current released and Draft entry unions and their types. */
export const workshopReleasedEntrySchema = workshopEntryUnion(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, 'released');
export const workshopDraftEntrySchema = workshopEntryUnion(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, 'draft');
export type WorkshopReleasedEntry = z.infer<typeof workshopReleasedEntrySchema>;
export type WorkshopDraftEntry = z.infer<typeof workshopDraftEntrySchema>;
/** A current Draft entry that adds a physical entry, and one that patches an existing entry. */
export type WorkshopDraftAddedEntry = Extract<WorkshopDraftEntry, Readonly<{ operation: 'add' }>>;
export type WorkshopDraftReplacementEntry = Extract<WorkshopDraftEntry, Readonly<{ operation: 'replace' }>>;
export type WorkshopReleasedAddedEntry = Extract<WorkshopReleasedEntry, Readonly<{ operation: 'add' }>>;
export type WorkshopReleasedReplacementEntry = Extract<WorkshopReleasedEntry, Readonly<{ operation: 'replace' }>>;
