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
 */
export const WORKSHOP_ENTRY_CONTENT_VERSIONS = Object.freeze([1, 2, 3] as const);
export type WorkshopEntryContentVersion = typeof WORKSHOP_ENTRY_CONTENT_VERSIONS[number];
export const CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION = 3 as const;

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
    released: { ...releasedContentV2, character: characterEntrySchemaV3 },
    draft: { ...draftContentV2, character: draftCharacterEntrySchemaV1.extend(characterFieldsV3) },
    published: { ...publishedContentV2, character: publishedWorldbookEntitySchemaV1.extend(characterFieldsV3) },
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

type EntryMembers<
  V extends WorkshopEntryContentVersion,
  F extends WorkshopEntryContentForm,
  Extra extends z.ZodRawShape,
> = V extends WorkshopEntryContentVersion ? {
  [Kind in keyof ContentMap<V, F> & string]: EntryMember<Kind, ContentMap<V, F>[Kind], Extra>
}[keyof ContentMap<V, F> & string] : never;

type ReferenceMembers<V extends WorkshopEntryContentVersion, Shape extends z.ZodRawShape> =
  V extends WorkshopEntryContentVersion ? {
    [Kind in WorkshopEntryKindAt<V>]: z.ZodObject<{ type: z.ZodLiteral<Kind> } & Shape, z.core.$strict>
  }[WorkshopEntryKindAt<V>] : never;

export type WorkshopEntryReferenceUnion<
  V extends WorkshopEntryContentVersion,
  Shape extends z.ZodRawShape,
> = z.ZodDiscriminatedUnion<[ReferenceMembers<V, Shape>, ...ReferenceMembers<V, Shape>[]], 'type'>;

export type WorkshopEntryUnion<
  V extends WorkshopEntryContentVersion,
  F extends WorkshopEntryContentForm,
  Extra extends z.ZodRawShape = Record<never, never>,
> = z.ZodDiscriminatedUnion<[EntryMembers<V, F, Extra>, ...EntryMembers<V, F, Extra>[]], 'type'>;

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
 * `{ type, content, ...extra }` entries of one frozen version and form. `extra`
 * is the carrier's own per-entry fields, such as a ReleaseDocument's restated
 * default switch.
 */
export function workshopEntryUnion<
  V extends WorkshopEntryContentVersion,
  F extends WorkshopEntryContentForm,
  Extra extends z.ZodRawShape = Record<never, never>,
>(version: V, form: F, extra?: Extra): WorkshopEntryUnion<V, F, Extra> {
  const content = WORKSHOP_ENTRY_CONTENT[version][form] as Readonly<Record<string, z.ZodType>>;
  const members = Object.entries(content).map(([kind, schema]) => z.strictObject({
    type: z.literal(kind),
    content: schema,
    ...extra,
  }));
  return z.discriminatedUnion('type', members as [typeof members[number], ...typeof members]) as unknown as
    WorkshopEntryUnion<V, F, Extra>;
}

export type WorkshopTaggedEntryUnion<
  F extends WorkshopEntryContentForm,
  Extra extends z.ZodRawShape = Record<never, never>,
> = z.ZodDiscriminatedUnion<{
  [V in WorkshopEntryContentVersion]: WorkshopEntryUnion<V, F, Extra & { contentVersion: z.ZodLiteral<V> }>
}[WorkshopEntryContentVersion][], 'contentVersion'>;

/**
 * One entry that carries its own tag, `{ contentVersion, type, content,
 * ...extra }`, for carriers that hold a single entry outside a tagged
 * collection, such as a Draft entry slice or an HTTP entry body.
 */
export function workshopTaggedEntryUnion<
  F extends WorkshopEntryContentForm,
  Extra extends z.ZodRawShape = Record<never, never>,
>(form: F, extra?: Extra): WorkshopTaggedEntryUnion<F, Extra> {
  const members = WORKSHOP_ENTRY_CONTENT_VERSIONS.map((version) => workshopEntryUnion(version, form, {
    ...extra,
    contentVersion: z.literal(version),
  }));
  return z.discriminatedUnion('contentVersion', members as [typeof members[number], ...typeof members]) as unknown as
    WorkshopTaggedEntryUnion<F, Extra>;
}

/**
 * Kind references of one frozen version: `{ type, ...member(kind) }`, for
 * carriers that index entries without their content, such as a `.dymod`
 * Manifest. `member` supplies the carrier's per-entry fields, which may depend
 * on the kind's facts.
 */
export function workshopEntryReferenceUnion<
  V extends WorkshopEntryContentVersion,
  Shape extends z.ZodRawShape,
>(
  version: V,
  member: (kind: WorkshopEntryKindAt<V>) => Shape,
): WorkshopEntryReferenceUnion<V, Shape> {
  const members = workshopEntryKindsAt(version).map((kind) => z.strictObject({
    type: z.literal(kind),
    ...member(kind),
  }));
  return z.discriminatedUnion('type', members as [typeof members[number], ...typeof members]) as unknown as
    WorkshopEntryReferenceUnion<V, Shape>;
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

/** Content of an older entry-content version, read at the current one. */
export function atCurrentWorkshopEntryContentVersion<Data extends Readonly<{ ordering: object }>>(data: Data) {
  return {
    ...data,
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
 * Lowest vocabulary that represents the entries, including authored character switches.
 */
export function lowestWorkshopEntryContentVersion(
  entries: Iterable<Readonly<{ type: WorkshopEntryKind; content?: unknown }>>,
): WorkshopEntryContentVersion {
  let version: WorkshopEntryContentVersion = 1;
  for (const { type, content } of entries) {
    if (type === 'character' && typeof content === 'object' && content !== null && 'injection' in content) return 3;
    version = Math.max(version, WORKSHOP_ENTRY_KIND_FACTS[type].introducedIn) as WorkshopEntryContentVersion;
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
 * Exact-permutation check binding each ordering of `version` to the entries of
 * its kinds.
 */
export function addWorkshopEntryOrderingIssues(
  version: WorkshopEntryContentVersion,
  entries: Readonly<Record<string, Readonly<{ type: WorkshopEntryKind }>>>,
  ordering: Readonly<Partial<Record<string, readonly string[]>>>,
  context: z.RefinementCtx,
  path: readonly (string | number)[] = ['ordering'],
): void {
  for (const key of workshopEntryOrderingKeysAt(version)) {
    const expected = Object.entries(entries)
      .filter(([, entry]) => WORKSHOP_ENTRY_KIND_FACTS[entry.type].orderingKey === key)
      .map(([entryId]) => entryId);
    addExactPermutationIssues(ordering[key] ?? [], expected, [...path, key], context);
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

/** Current released and Draft entry unions and their types. */
export const workshopReleasedEntrySchema = workshopEntryUnion(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, 'released');
export const workshopDraftEntrySchema = workshopEntryUnion(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, 'draft');
export type WorkshopReleasedEntry = z.infer<typeof workshopReleasedEntrySchema>;
export type WorkshopDraftEntry = z.infer<typeof workshopDraftEntrySchema>;
