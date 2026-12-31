import { nfcTextSchema } from '@daoyuan/schema/text';
import { imageSchemaV2 } from '@daoyuan/content/images';
import {
  type WorkshopEntryPatchJson,
  type WorkshopEntryEdits,
  workshopBuiltinEntryIdKind,
  workshopDraftEntryPatchSchema,
  workshopEntryPatchSchema,
  workshopTextPatchSchema,
  workshopEntryPatchTargetSchema,
} from '@daoyuan/domain/entry-patch';
import { entryIdSchema, stylePathSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import * as z from 'zod';

import {
  draftCharacterEntrySchemaV1,
  draftRegexEntrySchemaV1,
  draftScriptEntrySchemaV1,
  draftPatchImages,
  draftWorldbookEntitySchemaV1,
} from '@daoyuan/domain/entry-content/draft-content';
import {
  characterEntrySchemaV1,
  characterFieldsV3,
  characterEntrySchemaV3,
  mvuScopeSchema,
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
 * built-in or package entry in place. Entity replacements may sign a textPatch.
 * V5 adds an optional MVU scope to Worldbook and Character additions.
 */
const OPERATION_VERSIONS = [4, 5] as const;
export const WORKSHOP_ENTRY_CONTENT_VERSIONS = Object.freeze([1, 2, 3, ...OPERATION_VERSIONS] as const);
export type { WorkshopEntryKind };
export { normalizeDraftEntityContent } from '@daoyuan/domain/entry-content/draft-content';
export type WorkshopEntryContentVersion = typeof WORKSHOP_ENTRY_CONTENT_VERSIONS[number];
export const CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION = 5 as const;

/** The operations an entry of an operation-bearing version may declare. */
export const WORKSHOP_ENTRY_OPERATIONS = Object.freeze(['add', 'replace'] as const);
export type WorkshopEntryOperation = typeof WORKSHOP_ENTRY_OPERATIONS[number];

/** EC 4 and 5 share the same replacement vocabulary. */
export const workshopReplacementContentVersionSchema = z.literal(OPERATION_VERSIONS);
type WorkshopEntryOperationVersion = z.infer<typeof workshopReplacementContentVersionSchema>;

/** Whether entries of a version state their `operation`. */
export function workshopEntryContentVersionHasOperations(
  version: WorkshopEntryContentVersion,
): version is WorkshopEntryOperationVersion {
  return version >= OPERATION_VERSIONS[0];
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

const releasedContentV3 = Object.freeze({ ...releasedContentV2, character: characterEntrySchemaV3 });
const draftContentV3 = Object.freeze({ ...draftContentV2, character: draftCharacterEntrySchemaV1.extend(characterFieldsV3) });
const publishedContentV3 = Object.freeze({
  ...publishedContentV2,
  character: publishedWorldbookEntitySchemaV1.extend(characterFieldsV3),
});
const entryContentV3 = Object.freeze({
  released: releasedContentV3,
  draft: draftContentV3,
  published: publishedContentV3,
  orderingKeys: Object.freeze(['worldbookOrder', 'regexOrder', 'scriptOrder'] as const),
});
const entityFieldsV5 = { mvuScope: mvuScopeSchema.optional() };
const draftContentV5 = Object.freeze({
  ...draftContentV3,
  worldbook: draftContentV3.worldbook.extend(entityFieldsV5),
  character: draftContentV3.character.extend(entityFieldsV5),
});
const publishedContentV5 = Object.freeze({
  ...publishedContentV3,
  worldbook: publishedContentV3.worldbook.extend(entityFieldsV5),
  character: publishedContentV3.character.extend(entityFieldsV5),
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
  3: entryContentV3,
  // V4 keeps the V3 bodies; what changes is the entry around them.
  4: entryContentV3,
  5: Object.freeze({
    released: Object.freeze({
      ...releasedContentV3,
      worldbook: releasedContentV3.worldbook.extend(entityFieldsV5),
      character: releasedContentV3.character.extend(entityFieldsV5),
    }),
    draft: draftContentV5,
    published: publishedContentV5,
    orderingKeys: entryContentV3.orderingKeys,
  }),
});

type EntryContentVersions = typeof WORKSHOP_ENTRY_CONTENT;
/** Draft (incomplete), released (submitted) and published (signed, image URLs) bodies. */
export type WorkshopEntryContentForm = Exclude<keyof EntryContentVersions[1], 'orderingKeys'>;
type ContentMap<V extends WorkshopEntryContentVersion, F extends WorkshopEntryContentForm> =
  EntryContentVersions[V][F];
// Per-version types distribute over a union of versions, so a schema built for
// every version (`byWorkshopEntryContentVersion`) admits each version's kinds.
export type WorkshopEntryKindAt<V extends WorkshopEntryContentVersion> =
  V extends WorkshopEntryContentVersion ? keyof ContentMap<V, 'released'> & WorkshopEntryKind : never;
export type WorkshopEntryOrderingKeyAt<V extends WorkshopEntryContentVersion> =
  EntryContentVersions[V]['orderingKeys'][number];

type ReplacementFields<Kind extends string> =
  (typeof releasedReplacements)[Kind extends WorkshopEntityEntryKind
    ? 'withText' : 'json']['shape'];

type KindMember<Kind extends string, Fields extends z.ZodRawShape> =
  z.ZodObject<{ type: z.ZodLiteral<Kind> } & Fields, z.core.$strict>;

// Match the actual nested discriminators. Prior to operations, each kind has only its addition.
type EntryVariants<
  V extends WorkshopEntryContentVersion,
  Kind extends string,
  Add extends z.ZodRawShape,
  Replace extends z.ZodRawShape,
> = V extends WorkshopEntryOperationVersion
  ? z.ZodDiscriminatedUnion<[
      KindMember<Kind, Add & { operation: z.ZodLiteral<'add'> }>,
      KindMember<Kind, Replace & { operation: z.ZodLiteral<'replace'> }>,
    ], 'operation'>
  : KindMember<Kind, Add>;

// An authoring carrier may substitute a resource reference for a kind's addition.
// A stored replacement keeps its target and uses the same source as an addition.
type AdditionReferences = Readonly<Record<string, z.ZodObject>>;

type EntryMembers<
  V extends WorkshopEntryContentVersion,
  F extends WorkshopEntryContentForm,
  Extra extends z.ZodRawShape,
  ReplaceExtra extends z.ZodRawShape,
  References extends AdditionReferences,
  PatchReferences extends AdditionReferences,
> = V extends WorkshopEntryContentVersion ? {
  [Kind in keyof ContentMap<V, F> & string]: EntryVariants<
    V,
    Kind,
    (Kind extends keyof References ? References[Kind]['shape'] : { content: ContentMap<V, F>[Kind] & z.ZodType }) & Extra,
    (Kind extends keyof PatchReferences
      ? Pick<ReplacementFields<Kind>, 'target'> & Pick<PatchReferences[Kind]['shape'], 'source'>
      : ReplacementFields<Kind>) & ReplaceExtra
  >
}[keyof ContentMap<V, F> & string] : never;

type ReferenceMembers<
  V extends WorkshopEntryContentVersion,
  Add extends z.ZodRawShape,
  Replace extends z.ZodRawShape,
> = V extends WorkshopEntryContentVersion ? {
  [Kind in WorkshopEntryKindAt<V>]: EntryVariants<V, Kind, Add, Replace>
}[WorkshopEntryKindAt<V>] : never;

type ByEntryKind<Member extends z.core.$ZodTypeDiscriminable> =
  z.ZodDiscriminatedUnion<[Member, ...Member[]], 'type'>;

function byEntryKind<Member extends z.core.$ZodTypeDiscriminable>(members: Member[]): ByEntryKind<Member> {
  return z.discriminatedUnion('type', members as [Member, ...Member[]]);
}

export type WorkshopEntryReferenceUnion<
  V extends WorkshopEntryContentVersion,
  Shape extends z.ZodRawShape,
  ReplaceShape extends z.ZodRawShape = Record<never, never>,
> = ByEntryKind<ReferenceMembers<V, Shape, ReplaceShape>>;

export type WorkshopEntryUnion<
  V extends WorkshopEntryContentVersion,
  F extends WorkshopEntryContentForm,
  Extra extends z.ZodRawShape = Record<never, never>,
  ReplaceExtra extends z.ZodRawShape = Record<never, never>,
  References extends AdditionReferences = Record<never, never>,
  PatchReferences extends AdditionReferences = References,
> = ByEntryKind<EntryMembers<V, F, Extra, ReplaceExtra, References, PatchReferences>>;

function replacementSchemas(patch: typeof workshopEntryPatchSchema) {
  const json = z.strictObject({ target: workshopEntryPatchTargetSchema, patch });
  const withText = json.partial({ patch: true }).extend({ textPatch: workshopTextPatchSchema.optional() })
    .refine(entry => entry.patch !== undefined || entry.textPatch !== undefined, {
      path: ['patch'], message: 'A replacement requires patch or textPatch',
    });
  return { json, withText };
}

// Only an unfinished draft may have an empty JSON patch.
const draftReplacements = replacementSchemas(workshopDraftEntryPatchSchema);
export const draftJsonReplacementSchema = draftReplacements.json;
const releasedReplacements = replacementSchemas(workshopEntryPatchSchema);

/**
 * Manifest IDs name their kind. External targets need the exact selected
 * release to check the kind during resolution.
 */
export function addReplacementTargetKindIssues(
  entry: Readonly<{ type: string; target: Readonly<{ packageId: string; entryId: string }> }>,
  context: z.RefinementCtx,
): void {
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
 * Shared by tagged entries and the signed document inside an archive. Only
 * entity replacements may use a text diff, with or without JSON edits.
 */
export function workshopReplacementDocumentSchema(
  kind: WorkshopEntryKind,
  form: WorkshopEntryContentForm,
) {
  const schemas = form === 'draft' ? draftReplacements : releasedReplacements;
  return WORKSHOP_ENTRY_KIND_FACTS[kind].entity
    ? schemas.withText : schemas.json;
}

export function workshopReplacementEntrySchema<Kind extends WorkshopEntryKind>(
  kind: Kind,
  form: WorkshopEntryContentForm,
  replaceExtra?: z.ZodRawShape,
) {
  return workshopReplacementDocumentSchema(kind, form).safeExtend({
    type: z.literal(kind),
    operation: z.literal('replace'),
    ...replaceExtra,
  }).superRefine(addReplacementTargetKindIssues);
}

/** The body schema of one kind in one form at a version. */
type ContentSchemaAt<V extends WorkshopEntryContentVersion, F extends WorkshopEntryContentForm, K extends WorkshopEntryKind> =
  V extends WorkshopEntryContentVersion ? ContentMap<V, F>[K & keyof ContentMap<V, F>] : never;

export function workshopEntryContentSchemaAt<
  V extends WorkshopEntryContentVersion,
  F extends WorkshopEntryContentForm,
  K extends WorkshopEntryKindAt<V>,
>(version: V, form: F, kind: K): ContentSchemaAt<V, F, K> {
  const members: Readonly<Record<string, z.ZodType>> = WORKSHOP_ENTRY_CONTENT[version][form];
  return members[kind] as ContentSchemaAt<V, F, K>;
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
 * Body, resource and index carriers supply their own fields. The content version
 * selects the kinds and decides whether each kind also branches on operation.
 */
export function workshopEntryVariants<V extends WorkshopEntryContentVersion>(
  version: V,
  addition: (kind: WorkshopEntryKindAt<V>, operation: z.ZodRawShape) => z.ZodObject,
  replacement: (kind: WorkshopEntryKindAt<V>) => z.ZodObject,
) {
  const operations = workshopEntryContentVersionHasOperations(version);
  const tag: z.ZodRawShape = operations ? { operation: z.literal('add') } : {};
  const members = workshopEntryKindsAt(version).map((kind) => {
    const add = addition(kind, tag);
    return operations ? z.discriminatedUnion('operation', [add, replacement(kind)]) : add;
  });
  return byEntryKind(members);
}

/**
 * Entries of one frozen version and form. V1–V3 entries are `{ type, content,
 * ...extra }`. From V4 an entry states its operation: `{ type, operation:
 * 'add', content, ...extra }` or a replacement with a target and the edits
 * its tag admits. `extra` is the carrier's own fields of an addition, such
 * as a ReleaseDocument's restated default switch; a replacement has no body
 * and no switch of its own, so it takes `replaceExtra` instead.
 */
export function workshopEntryUnion<
  V extends WorkshopEntryContentVersion,
  F extends WorkshopEntryContentForm,
  Extra extends z.ZodRawShape = Record<never, never>,
  ReplaceExtra extends z.ZodRawShape = Record<never, never>,
>(version: V, form: F, extra?: Extra, replaceExtra?: ReplaceExtra): WorkshopEntryUnion<V, F, Extra, ReplaceExtra> {
  return workshopEntryVariants(
    version,
    (kind, operation) => z.strictObject({
      type: z.literal(kind),
      ...operation,
      content: workshopEntryContentSchemaAt(version, form, kind),
      ...extra,
    }),
    (kind) => workshopReplacementEntrySchema(kind, form, replaceExtra),
  ) as WorkshopEntryUnion<V, F, Extra, ReplaceExtra>;
}

export type WorkshopTaggedEntryUnion<
  F extends WorkshopEntryContentForm,
  Extra extends z.ZodRawShape = Record<never, never>,
  References extends AdditionReferences = Record<never, never>,
> = z.ZodDiscriminatedUnion<{
  [V in WorkshopEntryContentVersion]: WorkshopEntryUnion<
    V,
    F,
    Extra & { contentVersion: z.ZodLiteral<V> },
    Extra & { contentVersion: z.ZodLiteral<V> },
    References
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
  return byWorkshopEntryContentVersion((version) => {
    const tagged = { ...extra, contentVersion: z.literal(version) };
    return workshopEntryUnion(version, form, tagged, tagged);
  }) as unknown as WorkshopTaggedEntryUnion<F, Extra>;
}

/**
 * The latest native Regex/script resource vocabulary. Neither operations
 * nor MVU routing on inline entities change these stored bodies.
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
  return z.discriminatedUnion('contentVersion', members as [typeof members[number], ...typeof members]) as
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
  return workshopEntryVariants(
    version,
    (kind, operation) => z.strictObject({ type: z.literal(kind), ...operation, ...member(kind) }),
    (kind) => z.strictObject({ type: z.literal(kind), operation: z.literal('replace'), ...replaceMember?.(kind) }),
  ) as WorkshopEntryReferenceUnion<V, Shape, ReplaceShape>;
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

/**
 * The ordering member of every carrier tagged with an entry-content version:
 * its entry orders beside the styles and opening presets. Typed over every
 * version, so carrier refinements accept each member.
 */
export function workshopPackageOrderingSchemaAt(version: WorkshopEntryContentVersion) {
  return z.strictObject({
    ...workshopEntryOrderingShapeAt<WorkshopEntryContentVersion>(version),
    styleOrder: z.array(stylePathSchemaV1),
    openingPresetOrder: z.array(entryIdSchema),
  });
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
export function byWorkshopEntryContentVersion<Schema extends z.core.$ZodTypeDiscriminable>(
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

type WithOperation<Entry> = Entry extends Readonly<{ operation: WorkshopEntryOperation }>
  ? Entry : Entry & { operation: 'add' };

/**
 * Entries read at the current version: an entry of V1–V3 states no operation
 * and is an addition under its own package identity. A historical entry never
 * becomes a replacement, whatever its name, ID or body resembles.
 */
export function withWorkshopEntryOperation<Entry extends object>(entry: Entry): WithOperation<Entry> {
  return ('operation' in entry ? entry : { ...entry, operation: 'add' }) as WithOperation<Entry>;
}

export function withWorkshopEntryOperations<Entry extends object>(
  entries: Readonly<Record<string, Entry>>,
): Record<string, WithOperation<Entry>> {
  return Object.fromEntries(Object.entries(entries).map(([id, entry]) => [id, withWorkshopEntryOperation(entry)]));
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
  if (workshopEntryContentVersionHasOperations(version)) {
    return { ...entries };
  }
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
export const workshopEntryContentVersionSchema = z.literal(WORKSHOP_ENTRY_CONTENT_VERSIONS);

/**
 * Lowest vocabulary that represents all entries, including mixed additions and patches.
 */
export function lowestWorkshopEntryContentVersion(
  entries: Iterable<Readonly<{ type: WorkshopEntryKind; operation?: WorkshopEntryOperation; content?: unknown }>>,
): WorkshopEntryContentVersion {
  let version: WorkshopEntryContentVersion = 1;
  for (const { type, operation, content } of entries) {
    let introduced: WorkshopEntryContentVersion = WORKSHOP_ENTRY_KIND_FACTS[type].introducedIn;
    if (operation === 'replace') introduced = OPERATION_VERSIONS[0];
    else if (typeof content === 'object' && content !== null) {
      if (WORKSHOP_ENTRY_KIND_FACTS[type].entity && 'mvuScope' in content) return 5;
      if (type === 'character' && 'injection' in content) introduced = 3;
    }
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

type OrderableEntries = Readonly<Record<string, Readonly<{ type: WorkshopEntryKind; operation?: WorkshopEntryOperation }>>>;

/** Group additions once. Replacements never consume a physical ordering slot. */
export function workshopEntryOrders(version: WorkshopEntryContentVersion, entries: OrderableEntries) {
  const orders = new Map(workshopEntryKindsAt(version).map(kind => {
    const { orderingKey, orderGroup } = WORKSHOP_ENTRY_KIND_FACTS[kind];
    return [orderingKey, { group: orderGroup, entryIds: [] as string[] }] as const;
  }));
  for (const [id, entry] of Object.entries(entries)) {
    if (entry.operation !== 'replace') orders.get(WORKSHOP_ENTRY_KIND_FACTS[entry.type].orderingKey)?.entryIds.push(id);
  }
  return orders;
}

/** Each expected ID or path must occur exactly once. */
export function isExactWorkshopOrder(actual: readonly string[], expected: readonly string[]): boolean {
  if (actual.length !== expected.length) return false;
  const remaining = new Set(expected);
  return actual.every(id => remaining.delete(id));
}

/**
 * Submissions and signed packages admit preset-only content. An addition or
 * replacement is runtime content and requires a dependency path.
 */
export function workshopRuntimeContentIssues(owner: 'submission' | 'package') {
  return (content: Readonly<{
    dependencies: Readonly<Record<string, string>>;
    entries: Readonly<Record<string, unknown>>;
    openingPresets: Readonly<Record<string, unknown>>;
    ordering: Readonly<{ openingPresetOrder: readonly string[] }>;
  }>, context: z.RefinementCtx): void => {
    const runtime = Object.keys(content.entries).length > 0;
    const presets = Object.keys(content.openingPresets);
    if (!runtime && !presets.length) context.addIssue({
      code: 'custom', path: ['openingPresets'], message: `A ${owner} must contain runtime content or an opening preset`,
    });
    if (runtime && !Object.keys(content.dependencies).length) context.addIssue({
      code: 'custom', path: ['dependencies'], message: 'Runtime content must declare a dependency path',
    });
    if (!isExactWorkshopOrder(content.ordering.openingPresetOrder, presets)) context.addIssue({
      code: 'custom', path: ['ordering', 'openingPresetOrder'], message: 'Opening preset ordering must be an exact permutation',
    });
  };
}

/**
 * Exact-permutation check binding each ordering of `version` to the additions
 * of its kinds. A replacement has no physical entry of its own and therefore
 * no ordering slot: its target keeps the placement its owner gave it.
 */
export function addWorkshopEntryOrderingIssues(
  version: WorkshopEntryContentVersion,
  entries: OrderableEntries,
  ordering: Readonly<Partial<Record<string, readonly string[]>>>,
  context: z.RefinementCtx,
  path: readonly (string | number)[] = ['ordering'],
): void {
  for (const [key, { entryIds }] of workshopEntryOrders(version, entries)) {
    addExactPermutationIssues(ordering[key] ?? [], entryIds, [...path, key], context);
  }
}

/** Self-references never count as a direct owner dependency. */
export function replacementOwnerIssue(packageId: string, ownerId: string, direct: boolean) {
  if (ownerId === packageId) return 'self-target';
  return direct ? null : 'dependency-missing';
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
    const issue = replacementOwnerIssue(release.packageId, owner, Object.hasOwn(release.dependencies, owner));
    if (issue) context.addIssue({
      code: 'custom',
      path: [...path, entryId, 'target', 'packageId'],
      message: issue === 'self-target'
        ? 'A replacement cannot target an entry of its own package'
        : 'A replacement requires a direct dependency on its target owner',
    });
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

const authoredPatchImages = z.array(authoredPatchImageSchema);
/** LF or CRLF only. Most bodies have no CR, which a substring search rules out far faster than the regex. */
function hasOnlyLfOrCrlfLineEndings(text: string): boolean {
  return !text.includes('\r') || !/\r(?!\n)/u.test(text);
}
const patchBodyText = nfcTextSchema.refine(hasOnlyLfOrCrlfLineEndings, {
  message: 'Text must use LF or CRLF line endings',
});
const patchedWorldbook = publishedWorldbookEntitySchemaV1.shape.worldbook.safeExtend({ content: patchBodyText });
const patchedDraftWorldbook = draftWorldbookEntitySchemaV1.shape.worldbook.safeExtend({ content: patchBodyText });
const patchedBodies = {
  draft: {
    ...draftContentV5,
    script: replacementScriptContentSchema,
    worldbook: draftContentV5.worldbook.extend({ worldbook: patchedDraftWorldbook, images: draftPatchImages }),
    character: draftContentV5.character.extend({ worldbook: patchedDraftWorldbook, images: draftPatchImages }),
  },
  authored: {
    ...publishedContentV5,
    script: replacementScriptContentSchema,
    worldbook: publishedContentV5.worldbook.extend({ worldbook: patchedWorldbook, images: authoredPatchImages }),
    character: publishedContentV5.character.extend({ worldbook: patchedWorldbook, images: authoredPatchImages }),
  },
  published: {
    ...publishedContentV5,
    worldbook: publishedContentV5.worldbook.extend({ worldbook: patchedWorldbook }),
    character: publishedContentV5.character.extend({ worldbook: patchedWorldbook }),
    script: replacementScriptContentSchema,
  },
};

// Patch evaluation validates the input and returns the exact value, before any schema normalization.
export type WorkshopPatchedEntryContent<Kind extends WorkshopEntryKind, Form extends keyof typeof patchedBodies> =
  z.input<typeof patchedBodies[Form][Kind]>;

// The merger preserves the validated input bytes, including original line endings.
export type PublishedReplacement<Kind extends WorkshopEntryKind = WorkshopEntryKind> = {
  [K in Kind]: Readonly<{ kind: K; content: WorkshopPatchedEntryContent<K, 'published'> }>;
}[Kind];

/**
 * The original's version governs its decoding. Effective content uses the
 * current patch vocabulary. Draft forms admit incomplete input, submitted
 * images may name managed assets, and installation requires published URLs.
 */
export function workshopPatchedEntryContentSchema<Kind extends WorkshopEntryKind, Form extends keyof typeof patchedBodies>(
  kind: Kind,
  form: Form,
): typeof patchedBodies[Form][Kind] {
  return patchedBodies[form][kind];
}

/**
 * Check untyped originals from a card document or an editor response without rewriting
 * the source bytes. A verified ReleaseDocument already used its own published schema.
 */
export function isPublishedOriginalContent(kind: WorkshopEntryKind, content: unknown): content is WorkshopEntryPatchJson {
  return workshopPatchedEntryContentSchema(kind, 'published').safeParse(content).success;
}

export function replacementImagePatch(kind: WorkshopEntryKind, { patch }: WorkshopEntryEdits) {
  return patch?.length && WORKSHOP_ENTRY_KIND_FACTS[kind].entity ? patch : undefined;
}

export {
  authoredPatchImageFailure,
  mapWorkshopEntryPatchImages,
  workshopEntryPatchAssetIds,
} from './patch-images';

/** Current released and Draft entry unions and their types. */
export const workshopReleasedEntrySchema = workshopEntryUnion(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, 'released');
export const workshopDraftEntrySchema = workshopEntryUnion(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, 'draft');
/** Reuse the replace branch of each kind without parsing an addition's body. */
export const workshopDraftReplacementEntrySchema = byEntryKind(
  workshopDraftEntrySchema.options.map(({ options: [, replace] }) => replace),
);
export type WorkshopReleasedEntry = z.infer<typeof workshopReleasedEntrySchema>;
export type WorkshopDraftEntry = z.infer<typeof workshopDraftEntrySchema>;

/** Current content indexed by kind. Operation, identity and carrier metadata live outside it. */
export type WorkshopEntryContent<
  Kind extends WorkshopEntryKind,
  Form extends WorkshopEntryContentForm = 'published',
> = z.output<ContentMap<typeof CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, Form>[Kind]>;

/**
 * A complete addition across carrier versions. Before operations, the tag was absent.
 * The mapped union keeps each kind paired with its own content.
 */
export type WorkshopEntryAddition<Kind extends WorkshopEntryKind, Form extends WorkshopEntryContentForm> = {
  [K in Kind]: Readonly<{ type: K; operation?: 'add'; content: WorkshopEntryContent<K, Form> }>;
}[Kind];

/** The body installed in a native collection. Both entity kinds install their Worldbook. */
export type WorkshopNativeBody<Kind extends WorkshopInstallableEntryKind> =
  Kind extends WorkshopEntityEntryKind ? WorkshopEntryContent<Kind>['worldbook'] : WorkshopEntryContent<Kind>;

/**
 * Fields restored from an addition. The host locator, marker and live switch
 * belong to the installation. A script's name and initial state are authored.
 */
export type WorkshopControlledBody<Kind extends WorkshopInstallableEntryKind> =
  Kind extends WorkshopEntityEntryKind ? Omit<WorkshopNativeBody<Kind>, 'id' | 'comment' | 'enabled'>
    : Kind extends 'regex' ? Omit<WorkshopNativeBody<Kind>, 'id' | 'scriptName' | 'disabled'>
    : Omit<WorkshopNativeBody<Kind>, 'enabled'>;

/** A current Draft entry that adds a physical entry, and one that patches an existing entry. */
export type WorkshopDraftAddedEntry = Extract<WorkshopDraftEntry, Readonly<{ operation: 'add' }>>;
export type WorkshopDraftReplacementEntry = Extract<WorkshopDraftEntry, Readonly<{ operation: 'replace' }>>;
export type WorkshopReleasedReplacementEntry = Extract<WorkshopReleasedEntry, Readonly<{ operation: 'replace' }>>;
