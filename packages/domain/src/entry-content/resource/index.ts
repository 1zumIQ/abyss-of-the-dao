import { z } from 'zod';

import { blobIdSchema } from '@daoyuan/domain/mod-content/primitives';
import {
  WORKSHOP_ENTRY_CONTENT_VERSIONS,
  CURRENT_WORKSHOP_ENTRY_BODY_VERSION,
  draftJsonReplacementSchema,
  addReplacementTargetKindIssues,
  type WorkshopDraftReplacementEntry,
  byWorkshopEntryContentVersion,
  workshopEntryContentSchemaAt,
  workshopEntryVariants,
  workshopEntryKindsAt,
  workshopReplacementEntrySchema,
  workshopTaggedEntryBodyUnion,
  type WorkshopEntryAddition,
  type WorkshopEntryContent,
  type WorkshopEntryContentVersion,
  type WorkshopEntryUnion,
  type WorkshopTaggedEntryUnion,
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
} from '@daoyuan/domain/entry-content/draft-content';

/**
 * Regex and script additions keep their content in an immutable private
 * resource. Authoring carriers hold a reference: the entry's effective
 * metadata (name, default switch, Regex local ID) and the resource source.
 * The resource holds the complete normalized native content; materializing
 * applies the reference metadata to it, so a metadata change never reads or
 * rewrites the resource. Replacements keep the target on the reference and
 * the ordered patch in the resource.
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
 * Canonical byte bound derived from native `{ contentVersion, type, content }`:
 * the authoring entry budget plus the tag, so an entry is within the
 * authoring budget exactly when its resource is within this bound, and moving
 * content to a resource admits exactly the additions authoring admitted before.
 * Patches also check the complete declaration, including the target.
 * The database freezes the same literal (6,291,475) in its object CHECKs.
 */
export const WORKSHOP_ENTRY_CONTENT_MAX_BYTES = WORKSHOP_ENTRY_SOURCE_MAX_BYTES + WORKSHOP_ENTRY_CONTENT_TAG_MAX_BYTES;
export const WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE = 'application/json' as const;

/** The byte length of one canonical resource, as sources, uploads and quotas name it. */
export const entryContentByteLengthSchema = z.number().int().positive().max(WORKSHOP_ENTRY_CONTENT_MAX_BYTES).safe();

const entryContentObjectFields = {
  privateObjectId: z.uuidv7(),
  blobId: blobIdSchema,
  byteLength: entryContentByteLengthSchema,
};

/** A resource uploaded for the current Draft. */
const draftPrivateEntryContentSourceSchemaV1 = z.strictObject({
  kind: z.literal('draft_private'),
  ...entryContentObjectFields,
});

/**
 * A resource retained by a PackageRelease authoring snapshot. Unlike an
 * inherited image it stays private: inheritance needs the authoring source,
 * not a public object.
 */
const inheritedReleaseEntryContentSourceSchemaV1 = z.strictObject({
  kind: z.literal('inherited_release'),
  releaseId: z.uuidv7(),
  ...entryContentObjectFields,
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
function referenceMembers(names: Readonly<Record<WorkshopEntryResourceKind, z.ZodType<string, string>>>) {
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

const resourceReferences = {
  draft: draftEntryResourceReferenceMembers,
  released: releasedEntryResourceReferenceMembers,
};
type ReferenceForm = keyof typeof resourceReferences;
export type DraftRegexEntryReference = z.output<typeof draftEntryResourceReferenceMembers.regex>;
export type WorkshopEntryResourceReference = z.output<typeof draftEntryResourceReferenceMembers[WorkshopEntryResourceKind]>;

/**
 * Entries of an authoring carrier at one version: each kind that version
 * admits, with references for stored resources. Carriers built on this
 * never place an object locator into a frozen native content schema.
 */
export function workshopAuthoringEntryUnion<
  V extends WorkshopEntryContentVersion,
  F extends ReferenceForm,
  Extra extends z.ZodRawShape = Record<never, never>,
  PatchForm extends 'reference' | 'inline' = 'reference',
>(version: V, form: F, extra?: Extra, patchForm?: PatchForm) {
  const references = resourceReferences[form];
  return workshopEntryVariants(
    version,
    (kind, operation) => isWorkshopEntryResourceKind(kind)
      ? references[kind].extend({ ...extra, ...operation })
      : z.strictObject({ type: z.literal(kind), content: workshopEntryContentSchemaAt(version, form, kind), ...extra, ...operation }),
    (kind) => patchForm !== 'inline' && isWorkshopEntryResourceKind(kind)
      ? patchReferenceSchema.extend({ type: z.literal(kind), ...extra }).superRefine(addReplacementTargetKindIssues)
      : workshopReplacementEntrySchema(kind, form, extra),
  ) as WorkshopEntryUnion<V, F, Extra, Extra, typeof references,
    PatchForm extends 'inline' ? Record<never, never> : typeof references>;
}

/**
 * One authoring entry that carries its own entry-content tag, for carriers
 * that hold a single entry, such as a Draft entry slice.
 */
export function workshopTaggedAuthoringEntryUnion<F extends ReferenceForm>(form: F) {
  return byWorkshopEntryContentVersion((version) => workshopAuthoringEntryUnion(version, form, {
    contentVersion: z.literal(version),
  })) as WorkshopTaggedEntryUnion<F, Record<never, never>, typeof resourceReferences[F]>;
}

/** Whether an authoring entry is a resource reference rather than inline content. */
export function isWorkshopEntryResourceReference<Entry extends Readonly<{ type: string }>>(
  entry: Entry,
): entry is Extract<Entry, Readonly<{ source: EntryContentSourceV1 }>> {
  return 'source' in entry;
}

/** The effective metadata a reference owns. */
export type WorkshopEntryResourceMetadata = Readonly<
  Pick<WorkshopEntryResourceReference, 'name' | 'enabled'> & { localId: DraftRegexEntryReference['localId'] | null }
>;

type ResourceContent = {
  [Kind in WorkshopEntryResourceKind]: WorkshopEntryContent<Kind, 'draft'>;
};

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
 * Native uploads carry the body vocabulary of their frozen bytes.
 */
export function isNativeEntryResourceVersion(version: number): boolean {
  return version >= 1 && version <= CURRENT_WORKSHOP_ENTRY_BODY_VERSION;
}

const nativeResourceSchema = workshopTaggedEntryBodyUnion('draft');
const patchKind = z.enum(workshopEntryKindsAt(4).filter(isWorkshopEntryResourceKind));
const patchReferenceSchema = draftJsonReplacementSchema.pick({ target: true }).extend({
  type: patchKind, operation: z.literal('replace'), source: entryContentSourceSchemaV1,
});
export const patchResourceSchema = draftJsonReplacementSchema.pick({ patch: true }).extend({
  contentVersion: z.literal(4), type: patchKind,
});
export const entryContentResourceSchemaV1 = z.discriminatedUnion('contentVersion', [nativeResourceSchema, patchResourceSchema]);
type ResourceReplacement = Extract<WorkshopDraftReplacementEntry, { type: WorkshopEntryResourceKind }>;
export function isResourceReplacement(entry: WorkshopDraftReplacementEntry): entry is ResourceReplacement {
  return isWorkshopEntryResourceKind(entry.type);
}

export type PatchReference = z.output<typeof patchReferenceSchema>;
export type StoredResourceReference = PatchReference | (WorkshopEntryResourceReference & { operation?: 'add' });
export type EntryContentResourceV1 = z.infer<typeof entryContentResourceSchemaV1>;
export type WorkshopEntryResourceContent<Kind extends WorkshopEntryResourceKind> = {
  [K in WorkshopEntryResourceKind]: Readonly<Extract<z.output<typeof nativeResourceSchema>, { type: K }>>;
}[Kind];

/** Decodes a resource and requires its kind. */
export function parseEntryContentResource<Kind extends WorkshopEntryResourceKind>(
  kind: Kind,
  value: unknown,
): WorkshopEntryResourceContent<Kind> {
  const resource = nativeResourceSchema.parse(value);
  if (resource.type !== kind) {
    throw new EntryContentResourceMismatchError(`Entry content resource is ${resource.type}, expected ${kind}`);
  }
  return resource as WorkshopEntryResourceContent<Kind>;
}

/** Seed metadata of a new entry from its resource. */
export function seedWorkshopEntryResourceMetadata(
  resource: WorkshopEntryResourceContent<WorkshopEntryResourceKind>,
): WorkshopEntryResourceMetadata {
  return resource.type === 'regex'
    ? RESOURCE_KIND_BEHAVIOR.regex.metadataOf(resource.content)
    : RESOURCE_KIND_BEHAVIOR.script.metadataOf(resource.content);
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
  resource: EntryContentResourceV1,
  carrierVersion: WorkshopEntryContentVersion,
): WorkshopEntryAddition<Kind, 'draft'> {
  if ('patch' in resource) throw new EntryContentResourceMismatchError('An addition requires a native body');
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
  }) as WorkshopEntryAddition<Kind, 'draft'>;
}

export function materializeReplacement(reference: PatchReference, resource: EntryContentResourceV1): ResourceReplacement {
  if (!('patch' in resource) || resource.type !== reference.type) {
    throw new EntryContentResourceMismatchError('Expected a patch of the replacement kind');
  }
  return { type: reference.type, operation: reference.operation, target: reference.target, patch: resource.patch };
}

/** A resolved object: the source identity plus its owner-checked location. */
export type EntryContentSourceIdentity = Readonly<Pick<EntryContentSourceV1, 'privateObjectId' | 'blobId'>>;

export function entryContentSourceKey(source: EntryContentSourceIdentity): string {
  return `${source.privateObjectId}:${source.blobId}`;
}

/**
 * Reads verified resources for one operation. Implementations check the
 * object's package and environment, verify its bytes and may reuse recently
 * resolved objects.
 */
export interface EntryContentResolver {
  read(source: EntryContentSourceIdentity): Promise<EntryContentResourceV1>;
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
