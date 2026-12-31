import * as z from 'zod';

import {
  WIKI_ENTRY_TEXT_MAX_CODE_POINTS,
  wikiEntryContentSchema,
} from '@daoyuan/content/wiki-dataset/entry-content';
import { wikiEntryKindSchema } from '@daoyuan/content/wiki-dataset/identity';
import { WORKSHOP_UUID_PATTERN } from '@daoyuan/content/workshop-identity';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import { workshopAdminSearchSchemaV1 } from '@daoyuan/workshop-governance/identity/domain';
import {
  workshopModerationPackageRecordIdSchema,
  workshopPackageReleaseGovernancePackageSchemaV1,
} from '@daoyuan/workshop-governance/moderation/domain';

/**
 * HTTP contract of the Wiki entry editor: what moderators read and send when
 * they write, restore, hide or republish the Wiki document of a released
 * character or Worldbook entry.
 */

export const WIKI_ENTRY_ADMIN_SCHEMA_VERSION = 1 as const;

// The text limits and the content schema belong to the Dataset contract, which the generation gate shares.

/**
 * The request size a revision command may have, derived from the text limits
 * so every JSON.stringify command fits. A code point takes up to four UTF-8
 * bytes or six for an escaped control or lone surrogate. The rest (IDs,
 * property names and punctuation) stays under 8 KiB.
 */
export const WIKI_ENTRY_REVISION_COMMAND_MAX_BYTES = 6 * WIKI_ENTRY_TEXT_MAX_CODE_POINTS + 8 * 1_024;

/**
 * A UUID of Wiki authoring in the one form the database prints. An uppercase
 * spelling of the same UUID is refused, so an ID compares equal as text.
 */
export const wikiAuthoringUuidSchema = z.string().regex(WORKSHOP_UUID_PATTERN);
const uuidSchema = wikiAuthoringUuidSchema;

export const wikiEntryVisibilitySchema = z.enum(['listed', 'hidden']);
export const wikiContentAuthorSchema = z.enum(['agent', 'human']);

const releaseSchema = z.strictObject({
  releaseId: uuidSchema,
  version: z.string().min(1),
  displayName: z.string().min(1),
});

const revisionSchema = z.strictObject({
  revisionId: uuidSchema,
  parentRevisionId: uuidSchema.nullable(),
  title: z.string().nullable(),
  sourceReleaseId: uuidSchema,
  sourceVersion: z.string().min(1),
  contentAuthor: wikiContentAuthorSchema,
  /** The human editor of the content; null for Agent content. */
  contentAuthorName: z.string().nullable(),
  contentModel: z.string().nullable(),
  contentWritingRuleRevision: z.string().nullable(),
  /** Who performed the operation; null for an automatic run. */
  actorName: z.string().nullable(),
  visibility: wikiEntryVisibilitySchema,
  createdAt: z.iso.datetime(),
});
export type WikiEntryRevisionView = z.infer<typeof revisionSchema>;

const imageSchema = z.strictObject({ url: z.url(), theme: z.string() });

/**
 * How the public catalog relates to the selection: `live` and `absent` mean
 * it shows what is selected (the head, or nothing), `pending` that a
 * publication has not caught up, `unknown` that the catalog cannot be read.
 */
export const wikiEntryPublishedStateSchema = z.enum(['live', 'absent', 'pending', 'unknown']);
export type WikiEntryPublishedState = z.infer<typeof wikiEntryPublishedStateSchema>;

// Reads include released bodies, which can be longer than the editor's write limit.
const [characterContent, loreContent] = wikiEntryContentSchema.options;
const storedContentSchema = z.discriminatedUnion('kind', [
  characterContent.extend({ body: z.string() }),
  loreContent.extend({ body: z.string() }),
]);

export const wikiEntryEditorResponseSchema = z.strictObject({
  schemaVersion: z.literal(WIKI_ENTRY_ADMIN_SCHEMA_VERSION),
  data: z.strictObject({
    entryId: uuidSchema,
    packageRecordId: workshopModerationPackageRecordIdSchema,
    packageId: packageIdSchemaV1,
    packageWithdrawn: z.boolean(),
    /** The kind a document of this entry has; null when no available release holds it. */
    kind: wikiEntryKindSchema.nullable(),
    /** The package's highest available release. */
    latestRelease: releaseSchema.extend({ containsEntry: z.boolean() }).nullable(),
    head: z.strictObject({
      revision: revisionSchema,
      content: storedContentSchema,
      images: z.array(imageSchema),
      sourceAvailable: z.boolean(),
    }).nullable(),
    /**
     * The released entry to write from: the highest available release that
     * holds it. Null when none does or its document cannot be read now.
     */
    source: z.strictObject({
      version: z.string().min(1),
      name: z.string(),
      keys: z.array(z.string()),
      text: z.string(),
    }).nullable(),
    /** Whether a publication includes the entry now. */
    public: z.boolean(),
    published: wikiEntryPublishedStateSchema,
    history: z.array(revisionSchema),
  }),
});
export type WikiEntryEditorView = z.infer<typeof wikiEntryEditorResponseSchema>['data'];

export const wikiEntryRevisionResponseSchema = z.strictObject({
  schemaVersion: z.literal(WIKI_ENTRY_ADMIN_SCHEMA_VERSION),
  data: z.strictObject({
    revisionId: uuidSchema,
    content: storedContentSchema,
    images: z.array(imageSchema),
  }),
});
export type WikiEntryRevisionContentView = z.infer<typeof wikiEntryRevisionResponseSchema>['data'];

/** An entry's selected revision as a list shows it; the Wiki queues extend it. */
export const wikiPackageEntryHeadSchema = z.strictObject({
  revisionId: uuidSchema,
  title: z.string().nullable(),
  visibility: wikiEntryVisibilitySchema,
  contentAuthor: wikiContentAuthorSchema,
  /** False when the head was written against an older release. */
  sourceCurrent: z.boolean(),
});

/**
 * A work's Wiki entries tab: the work as its versions page heads it, then the entries of its
 * highest available release. A first-party page projection (schema evolution §2.1): it changes
 * in place with the page, and an open page refreshes past older bytes.
 */
export const wikiPackageEntriesResponseSchema = z.strictObject({
  schemaVersion: z.literal(WIKI_ENTRY_ADMIN_SCHEMA_VERSION),
  data: z.strictObject({
    package: workshopPackageReleaseGovernancePackageSchemaV1,
    /** The highest available release, whose entries are listed. */
    release: releaseSchema.nullable(),
    entries: z.array(z.strictObject({
      entryId: uuidSchema,
      kind: wikiEntryKindSchema,
      /** The entry's name in that release; null when its document cannot be read now. */
      name: z.string().nullable(),
      head: wikiPackageEntryHeadSchema.nullable(),
    })),
  }),
});
export type WikiPackageEntriesView = z.infer<typeof wikiPackageEntriesResponseSchema>['data'];

/**
 * What a work's Wiki entries tab shows of the listed entries: a search of their names, one kind,
 * and the entries that still need work (no Wiki page yet, or a page written for an older release).
 * The page filters the entries it read; the URL holds the choice.
 */
export const wikiPackageEntriesFilterSchema = z.object({
  search: workshopAdminSearchSchemaV1.default(''),
  kind: z.enum(['all', ...wikiEntryKindSchema.options]).default('all'),
  show: z.enum(['all', 'no-page', 'older-release']).default('all'),
});
export type WikiPackageEntriesFilter = z.infer<typeof wikiPackageEntriesFilterSchema>;

export const wikiEntryRevisionCommandSchema = z.strictObject({
  schemaVersion: z.literal(WIKI_ENTRY_ADMIN_SCHEMA_VERSION),
  data: z.strictObject({
    /** Becomes the revision ID. A retry repeats it; a new action uses a new one. */
    operationId: uuidSchema,
    /** The head revision the editor read, or null when it read none. */
    base: uuidSchema.nullable(),
    action: z.discriminatedUnion('type', [
      z.strictObject({ type: z.literal('save'), content: wikiEntryContentSchema }),
      z.strictObject({ type: z.literal('restore'), revisionId: uuidSchema }),
      z.strictObject({ type: z.literal('accept_generated_summary'), runId: uuidSchema }),
      z.strictObject({ type: z.literal('set_visibility'), visibility: wikiEntryVisibilitySchema }),
    ]),
  }),
});
export type WikiEntryRevisionCommand = z.infer<typeof wikiEntryRevisionCommandSchema>;

export const wikiEntryRevisionMutationResponseSchema = z.strictObject({
  schemaVersion: z.literal(WIKI_ENTRY_ADMIN_SCHEMA_VERSION),
  data: z.strictObject({
    revisionId: uuidSchema,
    /**
     * `not_started` means the selection is saved but no publication run was
     * started; the scheduled run publishes it.
     */
    publication: z.enum(['started', 'not_started']),
  }),
});

/** The head changed after the editor read it; nothing was written. */
export const WIKI_REVISION_CONFLICT_CODE = 'WIKI_REVISION_CONFLICT';
