import { z } from 'zod';

import { blobIdSchema } from '@daoyuan/domain/mod-content/primitives';
import {
  WORKSHOP_ENTRY_CONTENT_VERSIONS,
  workshopEntryContentSchemaAt,
  workshopEntryContentVersionHasOperations,
  workshopEntryKindsAt,
  workshopReplacementEntrySchema,
  workshopTaggedEntryBodyUnion,
  type WorkshopEntryBodyVersion,
  type WorkshopEntryContentVersion,
  type WorkshopEntryOperationVersion,
  type WorkshopEntryUnion,
} from '@daoyuan/domain/entry-content';
import { regexEntrySchemaV1, scriptEntrySchemaV1 } from '@daoyuan/domain/entry-content/kind-content';
import {
  WORKSHOP_ENTRY_KIND_FACTS,
  WORKSHOP_ENTRY_KINDS,
  type WorkshopEntryKind,
} from '@daoyuan/domain/entry-content/kinds';
import {
  draftRegexEntrySchemaV1,
  draftScriptEntrySchemaV1,
  type DraftRegexEntryV1,
  type DraftScriptEntryV1,
} from '@daoyuan/domain/entry-content/draft-content';

/**
 * Regex and script entries keep their content in an immutable private
 * resource. Authoring carriers hold a reference: the entry's effective
 * metadata (name, default switch, Regex local ID) and the resource source.
 * The resource holds the complete normalized native content; materializing
 * applies the reference metadata to it, so a metadata change never reads or
 * rewrites the resource.
 */
export type WorkshopEntryResourceKind = {
  [Kind in WorkshopEntryKind]: typeof WORKSHOP_ENTRY_KIND_FACTS[Kind]['resource'] extends true ? Kind : never
}[WorkshopEntryKind];

/** The resource kinds, Regex and script, in vocabulary order. */
export const WORKSHOP_ENTRY_RESOURCE_KINDS: readonly WorkshopEntryResourceKind[] = Object.freeze(
  WORKSHOP_ENTRY_KINDS.filter((kind): kind is WorkshopEntryResourceKind => WORKSHOP_ENTRY_KIND_FACTS[kind].resource),
);

export function isWorkshopEntryResourceKind(kind: string): kind is WorkshopEntryResourceKind {
  return (WORKSHOP_ENTRY_RESOURCE_KINDS as readonly string[]).includes(kind);
}

/**
 * The Workshop Authoring entry source budget: the canonical bytes of one
 * `{ type, content }` entry, the writer gate for script capacity. The Editor's
 * `WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES` is this value.
 */
export const WORKSHOP_ENTRY_SOURCE_MAX_BYTES = 6 * 1024 * 1024;

/**
 * The exact canonical bytes a resource adds to its entry: the
 * `"contentVersion":N` member and its separator, at the widest frozen version.
 * Canonical integers are ASCII, so characters are bytes. A resource is tagged
 * with a body vocabulary, and every version tag so far is one digit wide.
 */
export const WORKSHOP_ENTRY_CONTENT_TAG_MAX_BYTES = Math.max(
  ...WORKSHOP_ENTRY_CONTENT_VERSIONS.map((version) => `,"contentVersion":${version}`.length),
);

/**
 * Canonical byte bound of one resource `{ contentVersion, type, content }`:
 * the authoring entry budget plus the tag, so an entry is within the
 * authoring budget exactly when its resource is within this bound, and moving
 * content to a resource admits exactly the entries authoring admitted before.
 * The database freezes the same literal (6,291,475) in its object CHECKs.
 */
export const WORKSHOP_ENTRY_CONTENT_MAX_BYTES = WORKSHOP_ENTRY_SOURCE_MAX_BYTES + WORKSHOP_ENTRY_CONTENT_TAG_MAX_BYTES;
export const WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE = 'application/json' as const;

/** The byte length of one canonical resource, as sources, uploads and quotas name it. */
export const entryContentByteLengthSchema = z.number().int().positive().max(WORKSHOP_ENTRY_CONTENT_MAX_BYTES).safe();

/** A resource uploaded for the current Draft. */
const draftPrivateEntryContentSourceSchemaV1 = z.strictObject({
  kind: z.literal('draft_private'),
  privateObjectId: z.uuidv7(),
  blobId: blobIdSchema,
  byteLength: entryContentByteLengthSchema,
});

/**
 * A resource retained by a PackageRelease authoring snapshot. Unlike an
 * inherited image it stays private: inheritance needs the authoring source,
 * not a public object.
 */
const inheritedReleaseEntryContentSourceSchemaV1 = z.strictObject({
  kind: z.literal('inherited_release'),
  releaseId: z.uuidv7(),
  privateObjectId: z.uuidv7(),
  blobId: blobIdSchema,
  byteLength: entryContentByteLengthSchema,
});

export const entryContentSourceSchemaV1 = z.discriminatedUnion('kind', [
  draftPrivateEntryContentSourceSchemaV1,
  inheritedReleaseEntryContentSourceSchemaV1,
]);
export type EntryContentSourceV1 = z.infer<typeof entryContentSourceSchemaV1>;

export const regexLocalIdSchema = regexEntrySchemaV1.shape.id;

/**
 * Reference members by form. Each name is the owning native body's name field
 * (Regex `scriptName`, script `name`) in the same form, so a reference admits
 * exactly the names its materialized entry admits: Draft names may be empty
 * while an author edits; submitted names are labels.
 */
function referenceMembers(names: Readonly<{ regex: z.ZodType<string>; script: z.ZodType<string> }>) {
  return {
    regex: z.strictObject({
      type: z.literal('regex'),
      name: names.regex,
      enabled: z.boolean(),
      localId: regexLocalIdSchema,
      source: entryContentSourceSchemaV1,
    }),
    script: z.strictObject({
      type: z.literal('script'),
      name: names.script,
      enabled: z.boolean(),
      source: entryContentSourceSchemaV1,
    }),
  };
}

export const draftEntryResourceReferenceMembers = Object.freeze(referenceMembers({
  regex: draftRegexEntrySchemaV1.shape.scriptName,
  script: draftScriptEntrySchemaV1.shape.name,
}));
export const releasedEntryResourceReferenceMembers = Object.freeze(referenceMembers({
  regex: regexEntrySchemaV1.shape.scriptName,
  script: scriptEntrySchemaV1.shape.name,
}));

export type DraftRegexEntryReference = z.infer<typeof draftEntryResourceReferenceMembers.regex>;
export type DraftScriptEntryReference = z.infer<typeof draftEntryResourceReferenceMembers.script>;
export type WorkshopEntryResourceReference = DraftRegexEntryReference | DraftScriptEntryReference;

export type ReleasedRegexEntryReference = z.infer<typeof releasedEntryResourceReferenceMembers.regex>;
export type ReleasedScriptEntryReference = z.infer<typeof releasedEntryResourceReferenceMembers.script>;

type ReferenceForm = 'draft' | 'released';
type ReferenceMembersAt<V extends WorkshopEntryContentVersion, F extends ReferenceForm> = F extends 'draft'
  ? (V extends 1 ? DraftRegexEntryReference : DraftRegexEntryReference | DraftScriptEntryReference)
  : (V extends 1 ? ReleasedRegexEntryReference : ReleasedRegexEntryReference | ReleasedScriptEntryReference);
/** From the first version with operations, a reference states that it is an addition. */
type ReferenceAt<V extends WorkshopEntryContentVersion, F extends ReferenceForm> =
  V extends WorkshopEntryOperationVersion
    ? ReferenceMembersAt<V, F> & { operation: 'add' }
    : ReferenceMembersAt<V, F>;

/**
 * An authoring carrier's entry at one frozen entry-content version: inline
 * Worldbook/Character content, a Regex/script resource reference or, from the
 * first version with operations, an inline replacement of any kind. A
 * replacement holds a patch and no native body, so it needs no resource.
 */
export type WorkshopAuthoringEntryAt<V extends WorkshopEntryContentVersion, F extends ReferenceForm> =
  V extends WorkshopEntryContentVersion
    ? Exclude<z.infer<WorkshopEntryUnion<V, F>>, Readonly<{ type: WorkshopEntryResourceKind; content: unknown }>>
      | ReferenceAt<V, F>
    : never;

/**
 * Entries of an authoring carrier at one version: each kind that version
 * admits, with resource kinds' additions as references. Carriers built on this
 * never place an object locator into a frozen native content schema.
 */
export function workshopAuthoringEntryUnion<V extends WorkshopEntryContentVersion, F extends ReferenceForm>(
  version: V,
  form: F,
  extra: z.ZodRawShape = {},
): z.ZodType<WorkshopAuthoringEntryAt<V, F>> {
  const references = form === 'draft' ? draftEntryResourceReferenceMembers : releasedEntryResourceReferenceMembers;
  const operations = workshopEntryContentVersionHasOperations(version);
  const added = operations ? { ...extra, operation: z.literal('add') } : extra;
  const members = workshopEntryKindsAt(version).map((kind) => {
    const addition = isWorkshopEntryResourceKind(kind)
      ? references[kind].extend(added)
      : z.strictObject({
        type: z.literal(kind),
        content: (workshopEntryContentSchemaAt as (v: number, f: string, k: string) => z.ZodType)(version, form, kind),
        ...added,
      });
    return operations
      ? z.discriminatedUnion('operation', [addition, workshopReplacementEntrySchema(kind, form, extra)])
      : addition;
  });
  return z.discriminatedUnion('type', members as unknown as [z.ZodObject, ...z.ZodObject[]]) as unknown as
    z.ZodType<WorkshopAuthoringEntryAt<V, F>>;
}

/**
 * One authoring entry that carries its own entry-content tag, for carriers
 * that hold a single entry, such as a Draft entry slice.
 */
export function workshopTaggedAuthoringEntryUnion<F extends ReferenceForm>(form: F): z.ZodType<{
  [V in WorkshopEntryContentVersion]: WorkshopAuthoringEntryAt<V, F> & { contentVersion: V }
}[WorkshopEntryContentVersion]> {
  const members = WORKSHOP_ENTRY_CONTENT_VERSIONS.map((version) => workshopAuthoringEntryUnion(version, form, {
    contentVersion: z.literal(version),
  }));
  return z.discriminatedUnion('contentVersion', members as unknown as [z.ZodObject, ...z.ZodObject[]]) as never;
}

/** Whether an authoring entry is a resource reference rather than inline content. */
export function isWorkshopEntryResourceReference<Entry extends Readonly<{ type: string }>>(
  entry: Entry,
): entry is Extract<Entry, Readonly<{ source: EntryContentSourceV1 }>> {
  return 'source' in entry;
}

/** The effective metadata a reference owns. */
export type WorkshopEntryResourceMetadata = Readonly<{
  name: string;
  enabled: boolean;
  localId: string | null;
}>;

type ResourceContent = Readonly<{
  regex: DraftRegexEntryV1;
  script: DraftScriptEntryV1;
}>;

type ResourceKindBehavior<Kind extends WorkshopEntryResourceKind> = Readonly<{
  /** Metadata seeded from an imported native object. */
  metadataOf: (content: ResourceContent[Kind]) => WorkshopEntryResourceMetadata;
  /** The effective native body: the resource with the reference metadata applied. */
  project: (content: ResourceContent[Kind], metadata: WorkshopEntryResourceMetadata) => ResourceContent[Kind];
}>;

const RESOURCE_KIND_BEHAVIOR: { readonly [Kind in WorkshopEntryResourceKind]: ResourceKindBehavior<Kind> } = {
  regex: {
    metadataOf: (content) => ({ name: content.scriptName, enabled: !content.disabled, localId: content.id }),
    project: (content, metadata) => ({
      ...content,
      id: metadata.localId ?? content.id,
      scriptName: metadata.name,
      disabled: !metadata.enabled,
    }),
  },
  script: {
    metadataOf: (content) => ({ name: content.name, enabled: content.enabled, localId: null }),
    project: (content, metadata) => ({ ...content, name: metadata.name, enabled: metadata.enabled }),
  },
};

/** The metadata a reference carries, read without its resource. */
export function workshopEntryResourceMetadata(reference: WorkshopEntryResourceReference): WorkshopEntryResourceMetadata {
  return {
    name: reference.name,
    enabled: reference.enabled,
    localId: reference.type === 'regex' ? reference.localId : null,
  };
}

/**
 * The stored resource: one tagged Draft-form native entry. The tag travels
 * with the bytes, so a resource keeps the frozen entry-content version it was
 * prepared with and no entry-content schema changes meaning.
 */
export const entryContentResourceSchemaV1 = workshopTaggedEntryBodyUnion('draft');
export type EntryContentResourceV1 = z.infer<typeof entryContentResourceSchemaV1>;
export type WorkshopEntryResourceContent<Kind extends WorkshopEntryResourceKind> = Readonly<{
  contentVersion: WorkshopEntryBodyVersion;
  type: Kind;
  content: ResourceContent[Kind];
}>;

/** Decodes a resource and requires its kind. */
export function parseEntryContentResource<Kind extends WorkshopEntryResourceKind>(
  kind: Kind,
  value: unknown,
): WorkshopEntryResourceContent<Kind> {
  const resource = entryContentResourceSchemaV1.parse(value);
  if (resource.type !== kind) {
    throw new EntryContentResourceMismatchError(`Entry content resource is ${resource.type}, expected ${kind}`);
  }
  return resource as unknown as WorkshopEntryResourceContent<Kind>;
}

/** Seed metadata of a new entry from its resource. */
export function seedWorkshopEntryResourceMetadata<Kind extends WorkshopEntryResourceKind>(
  resource: WorkshopEntryResourceContent<Kind>,
): WorkshopEntryResourceMetadata {
  return (RESOURCE_KIND_BEHAVIOR[resource.type] as ResourceKindBehavior<Kind>).metadataOf(resource.content);
}

export class EntryContentResourceMismatchError extends Error {
  override readonly name = 'EntryContentResourceMismatchError';
}

/**
 * The materialized native entry of a reference. A resource tagged with a
 * newer entry-content version than its carrier cannot be represented there.
 */
export function materializeWorkshopEntryResource<Kind extends WorkshopEntryResourceKind>(
  reference: Extract<WorkshopEntryResourceReference, { type: Kind }> & Readonly<{ operation?: 'add' }>,
  resource: WorkshopEntryResourceContent<WorkshopEntryResourceKind>,
  carrierVersion: WorkshopEntryContentVersion,
): Readonly<{ type: Kind; operation?: 'add'; content: ResourceContent[Kind] }> {
  if (resource.type !== reference.type) {
    throw new EntryContentResourceMismatchError(
      `Entry content resource is ${resource.type}, but the entry is ${reference.type}`,
    );
  }
  if (resource.contentVersion > carrierVersion) {
    throw new EntryContentResourceMismatchError(
      `Entry content resource version ${resource.contentVersion} exceeds its carrier version ${carrierVersion}`,
    );
  }
  const behavior = RESOURCE_KIND_BEHAVIOR[reference.type as Kind] as ResourceKindBehavior<Kind>;
  // A reference of a version with operations states that it is an addition,
  // and so does the native entry it materializes to.
  return Object.freeze({
    type: reference.type as Kind,
    ...(reference.operation === undefined ? {} : { operation: reference.operation }),
    content: behavior.project(
      resource.content as ResourceContent[Kind],
      workshopEntryResourceMetadata(reference),
    ),
  });
}

/** A resolved object: the source identity plus its owner-checked location. */
export type EntryContentSourceIdentity = Readonly<{ privateObjectId: string; blobId: string }>;

/**
 * Reads verified resources for one operation. Implementations check the
 * object's package and environment, verify its bytes and may reuse recently
 * resolved objects.
 */
export interface EntryContentResolver {
  read(source: EntryContentSourceIdentity): Promise<EntryContentResourceV1>;
}

const MATERIALIZATION_CONCURRENCY = 8;

/**
 * Reads one resource per item with bounded concurrency, visiting each batch
 * before the next is read. Callers pass each object once.
 */
export async function readEntryContentResourcesInBatches<Item>(
  items: readonly Item[],
  sourceOf: (item: Item) => EntryContentSourceIdentity,
  resolver: EntryContentResolver,
  visit: (item: Item, resource: EntryContentResourceV1) => void,
): Promise<void> {
  for (let index = 0; index < items.length; index += MATERIALIZATION_CONCURRENCY) {
    const batch = items.slice(index, index + MATERIALIZATION_CONCURRENCY);
    const resources = await Promise.all(batch.map((item) => resolver.read(sourceOf(item))));
    for (const [offset, item] of batch.entries()) visit(item, resources[offset]!);
  }
}

type MaterializedResourceEntry = Readonly<{
  type: WorkshopEntryResourceKind;
  operation?: 'add';
  content: ResourceContent[WorkshopEntryResourceKind];
}>;

/**
 * Materializes every reference in an entry map, reading each object once with
 * bounded concurrency. Each batch is projected and admitted before the next
 * batch is read; original resource bodies are not retained here. Inline
 * entries pass through unchanged.
 */
export async function materializeWorkshopEntries<Entry extends Readonly<{ type: string }>>(
  entries: Readonly<Record<string, Entry>>,
  carrierVersion: WorkshopEntryContentVersion,
  resolver: EntryContentResolver,
  admitResourceEntry?: (entryId: string, entry: MaterializedResourceEntry) => void,
): Promise<Record<string, Exclude<Entry, WorkshopEntryResourceReference> | MaterializedResourceEntry>> {
  const sources = new Map<string, {
    source: EntryContentSourceIdentity;
    references: [string, WorkshopEntryResourceReference][];
  }>();
  const materialized: Record<string, Entry | MaterializedResourceEntry> = { ...entries };
  for (const [entryId, entry] of Object.entries(entries)) {
    if (!isWorkshopEntryResourceReference(entry)) continue;
    const reference = entry as unknown as WorkshopEntryResourceReference;
    const key = `${reference.source.privateObjectId}:${reference.source.blobId}`;
    const group = sources.get(key);
    if (group) group.references.push([entryId, reference]);
    else sources.set(key, { source: reference.source, references: [[entryId, reference]] });
  }
  await readEntryContentResourcesInBatches([...sources.values()], ({ source }) => source, resolver, (group, resource) => {
    for (const [entryId, reference] of group.references) {
      const entry = materializeWorkshopEntryResource(
        reference,
        resource as WorkshopEntryResourceContent<WorkshopEntryResourceKind>,
        carrierVersion,
      );
      admitResourceEntry?.(entryId, entry);
      materialized[entryId] = entry;
    }
  });
  return materialized as Record<string, Exclude<Entry, WorkshopEntryResourceReference> | MaterializedResourceEntry>;
}

/**
 * Diff-facing content of a reference: its metadata and resource identity. A
 * replacement shows as a changed blob without reading either resource.
 */
export function workshopEntryResourceDiffContent(reference: WorkshopEntryResourceReference) {
  return {
    ...workshopEntryResourceMetadata(reference),
    resource: { blobId: reference.source.blobId, byteLength: reference.source.byteLength },
  };
}
