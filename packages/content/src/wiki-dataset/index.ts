import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
// Type-only: the Dataset reader's closure stays out of the search runtime.
import type { CatalogSearchArtifactKind } from '@daoyuan/search/resource';
import { z } from 'zod';

import { characterRecordSchema } from '@daoyuan/content/character/domain/contracts';
import { managedImageSchema } from '@daoyuan/content/images';
import { loreRecordSchema } from '@daoyuan/content/lore/domain/contracts';
import {
  WORKSHOP_UUID_PATTERN,
  WORKSHOP_PACKAGE_ID_PATTERN,
} from '@daoyuan/content/workshop-identity';

import { WIKI_CHARACTER_FACET_FIELDS, type WikiCharacterFacetField } from './character-facets';
import {
  wikiDatasetIdSchema,
  wikiEntryIdSchema,
  wikiEntryKindSchema,
  wikiEntryReferenceSchema,
} from './identity';

export * from './identity';

/**
 * Wiki Dataset contract: the only interface between the publishing Workshop
 * and the reading Wiki. Immutable resources live in Workers KV under a key
 * derived from the SHA-256 of their stored UTF-8 bytes. Pointer, catalog,
 * manifest and entry documents are versioned Envelopes stored as canonical
 * JSON; named Dataset resources and search artifacts keep the bytes and
 * schemas of their existing formats.
 * See docs/architecture/wiki-datasets-and-workshop-publishing.md.
 */

export const WIKI_DATASET_SCHEMA_VERSION = 1 as const;

/** Pattern source of a resource revision, for patterns that embed one. */
export const WIKI_RESOURCE_REVISION_SOURCE = '[a-f0-9]{64}';
/** Pattern source of a search scope name. */
const WIKI_SEARCH_SCOPE_SOURCE = '[a-z][a-z0-9-]{0,31}';

/** Lowercase hex SHA-256 of a resource's stored UTF-8 bytes. */
export const wikiResourceRevisionSchema = z.string().regex(new RegExp(`^${WIKI_RESOURCE_REVISION_SOURCE}$`, 'u'));
export type WikiResourceRevision = z.infer<typeof wikiResourceRevisionSchema>;

const WIKI_SEARCH_SCOPE_PATTERN = new RegExp(`^${WIKI_SEARCH_SCOPE_SOURCE}$`, 'u');
const WIKI_RESOURCE_NAME_PATTERN = /^[a-z][a-z0-9-]{0,63}$/u;

/**
 * The named Dataset-level resources Datasets publish. A name identifies the
 * format of its stored bytes, so producers and readers name them only here.
 */
export const WIKI_DATASET_RESOURCES = Object.freeze({
  changelog: 'changelog',
  datasetIndex: 'dataset-index',
  fortuneIndex: 'fortune-index',
  loreIndex: 'lore-index',
  searchManifest: 'search-manifest',
  termSummaries: 'term-summaries',
} as const);
export type WikiDatasetResourceName = typeof WIKI_DATASET_RESOURCES[keyof typeof WIKI_DATASET_RESOURCES];

/**
 * The kind a Dataset search reference names each search artifact by: the
 * native Orama index keeps its name, the legacy document set is `documents`.
 */
export const WIKI_DATASET_SEARCH_KIND_OF_ARTIFACT = Object.freeze({
  orama: 'orama',
  legacy: 'documents',
} as const satisfies Record<CatalogSearchArtifactKind, string>);
export type WikiDatasetSearchKind = typeof WIKI_DATASET_SEARCH_KIND_OF_ARTIFACT[CatalogSearchArtifactKind];
const WIKI_DATASET_SEARCH_KINDS = Object.values(WIKI_DATASET_SEARCH_KIND_OF_ARTIFACT) as unknown as readonly [
  WikiDatasetSearchKind,
  ...WikiDatasetSearchKind[],
];

const ENTRY_KEY_PREFIX = 'wiki:entry:';

/** Logical KV key layout. Only `current` is mutable. */
export const wikiDatasetKeys = Object.freeze({
  prefix: 'wiki:',
  current: 'wiki:current',
  catalog: (revision: WikiResourceRevision) => `wiki:catalog:${revision}`,
  dataset: (revision: WikiResourceRevision) => `wiki:dataset:${revision}`,
  /** The prefix every entry document key starts with. */
  entryPrefix: ENTRY_KEY_PREFIX,
  entry: (revision: WikiResourceRevision) => `${ENTRY_KEY_PREFIX}${revision}`,
  resource: (revision: WikiResourceRevision) => `wiki:resource:${revision}`,
  search: (revision: WikiResourceRevision, scope: string) => `wiki:search:${revision}:${scope}`,
});

export type WikiDatasetKeyKind = 'catalog' | 'dataset' | 'entry' | 'resource' | 'search';

const WIKI_IMMUTABLE_KEY_PATTERN = new RegExp(
  `^wiki:(?:(catalog|dataset|entry|resource):(${WIKI_RESOURCE_REVISION_SOURCE})`
    + `|(search):(${WIKI_RESOURCE_REVISION_SOURCE}):(${WIKI_SEARCH_SCOPE_SOURCE}))$`,
  'u',
);

/** The kind and revision of an immutable resource key; null for any other key. */
export function parseWikiDatasetKey(key: string): Readonly<{
  kind: WikiDatasetKeyKind;
  revision: WikiResourceRevision;
}> | null {
  const match = WIKI_IMMUTABLE_KEY_PATTERN.exec(key);
  if (match === null) return null;
  const kind = (match[1] ?? match[3]) as WikiDatasetKeyKind;
  const revision = match[2] ?? match[4];
  return revision === undefined ? null : { kind, revision };
}

/** Write time carried as KV key metadata; retention reads it from key listings. */
export const wikiDatasetKeyMetadataSchema = z.object({
  writtenAt: z.iso.datetime(),
});
export type WikiDatasetKeyMetadata = z.infer<typeof wikiDatasetKeyMetadataSchema>;

export const wikiDatasetSourceKindSchema = z.enum(['builtin', 'workshop']);
export type WikiDatasetSourceKind = z.infer<typeof wikiDatasetSourceKindSchema>;

const wikiEntryBuiltinSourceSchema = z.object({
  kind: z.literal('builtin'),
  version: z.string().min(1),
  gitRevision: z.string().regex(/^[a-f0-9]{40}$/u),
});

const wikiEntryWorkshopSourceSchema = z.object({
  kind: z.literal('workshop'),
  releaseId: z.string().regex(WORKSHOP_UUID_PATTERN),
  entryId: z.string().regex(WORKSHOP_UUID_PATTERN),
  /** The release's package SemVer, so a page can name its source without a Workshop read. */
  version: z.string().min(1),
});

/** The source an entry's own document was written from: a builtin version or one Workshop release entry. */
export const wikiEntryOwnSourceSchema = z.discriminatedUnion('kind', [
  wikiEntryBuiltinSourceSchema,
  wikiEntryWorkshopSourceSchema,
]);
export type WikiEntryOwnSource = z.infer<typeof wikiEntryOwnSourceSchema>;

/**
 * Another entry used as substantive evidence. It names no revision: a page
 * links to the cited entry as the Wiki shows it now. Character and Lore
 * numbers repeat inside one builtin Dataset, so the reference carries the
 * cited entry's kind.
 */
const wikiEntryCitationSchema = wikiEntryReferenceSchema.extend({
  kind: z.literal('entry'),
  entryKind: wikiEntryKindSchema,
});
export type WikiEntryCitation = z.infer<typeof wikiEntryCitationSchema>;

export const wikiEntrySourceSchema = z.discriminatedUnion('kind', [
  wikiEntryBuiltinSourceSchema,
  wikiEntryWorkshopSourceSchema,
  wikiEntryCitationSchema,
]);
export type WikiEntrySource = z.infer<typeof wikiEntrySourceSchema>;

const wikiEntryTextListSchema = z.array(z.string().min(1)).refine(
  (values) => new Set(values).size === values.length,
  'Entry text lists must be unique',
);

const wikiEntryCommonShape = {
  id: wikiEntryIdSchema,
  title: z.string().min(1),
  aliases: wikiEntryTextListSchema,
  keywords: wikiEntryTextListSchema,
  summary: z.string(),
  /** Markdown body in the authored language. */
  body: z.string(),
  images: z.array(managedImageSchema),
  /** The entry's own source first, then related entries used as substantive evidence. */
  sources: z.array(wikiEntrySourceSchema).min(1).refine(
    ([own]) => own?.kind !== 'entry',
    'The first source is the entry\'s own',
  ),
};

/**
 * The facets of `WIKI_CHARACTER_FACET_FIELDS`, each optional text; an absent
 * one is unknown. A name outside the list is dropped on read, so a reader
 * older than a new facet still reads the document.
 */
export const wikiCharacterFacetsSchema = z.object(Object.fromEntries(
  WIKI_CHARACTER_FACET_FIELDS.map((field) => [field, z.string().min(1).optional()]),
) as Record<WikiCharacterFacetField, z.ZodOptional<z.ZodString>>);

/**
 * What the facets do not cover, such as a mod's own power system: open names
 * and values taken from the content. Shown and searched with the entry, and
 * a filter only among the entries of its own Dataset. Left out when empty.
 */
export const wikiCharacterExtrasSchema = z.record(z.string().min(1), z.string().min(1));
export type WikiCharacterExtras = z.infer<typeof wikiCharacterExtrasSchema>;

export const wikiEntryDocumentDataSchema = z.discriminatedUnion('kind', [
  z.object({
    ...wikiEntryCommonShape,
    kind: z.literal('character'),
    facets: wikiCharacterFacetsSchema,
    extras: wikiCharacterExtrasSchema.optional(),
    /**
     * The complete generated character record of a builtin entry, so its page
     * renders exactly as the generated catalog did. Workshop documents omit it.
     */
    builtin: characterRecordSchema.optional(),
  }),
  z.object({
    ...wikiEntryCommonShape,
    kind: z.literal('lore'),
    category: z.string().min(1),
    /** The complete generated Lore record of a builtin entry. Workshop documents omit it. */
    builtin: loreRecordSchema.optional(),
  }),
]);
export type WikiEntryDocument = z.infer<typeof wikiEntryDocumentDataSchema>;

/** A document's own source: the first of its sources, which the schema keeps from being a citation. */
export function wikiEntryOwnSource(document: Pick<WikiEntryDocument, 'sources'>): WikiEntryOwnSource {
  const [own] = document.sources;
  if (own === undefined || own.kind === 'entry') throw new Error('A Wiki entry document names its own source first');
  return own;
}

/** The entries a document cites as evidence, in the order it names them. */
export function wikiEntryCitations(document: Pick<WikiEntryDocument, 'sources'>): WikiEntryCitation[] {
  return document.sources.filter((source) => source.kind === 'entry');
}

/** `wiki:entry:<revision>` and the document held by an editorial revision row. */
export const wikiEntryDocumentCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WIKI_DATASET_SCHEMA_VERSION,
  dataSchema: wikiEntryDocumentDataSchema,
});

/**
 * A Workshop entry as an earlier available release of its package had it:
 * that release and the document written from it.
 */
const wikiDatasetEntryEditionSchema = z.object({
  source: wikiEntryWorkshopSourceSchema,
  document: wikiResourceRevisionSchema,
});
export type WikiDatasetEntryEdition = z.infer<typeof wikiDatasetEntryEditionSchema>;

export const wikiDatasetEntrySummarySchema = z.object({
  id: wikiEntryIdSchema,
  kind: wikiEntryKindSchema,
  title: z.string().min(1),
  aliases: wikiEntryTextListSchema,
  /** Lore category; absent for characters. */
  category: z.string().min(1).optional(),
  /**
   * A Workshop character's facets and extras, so a list filters without
   * reading documents. Builtin summaries leave both out: the builtin gallery
   * reads the generated index.
   */
  facets: wikiCharacterFacetsSchema.optional(),
  extras: wikiCharacterExtrasSchema.optional(),
  document: wikiResourceRevisionSchema,
  /** The entry's own source, which may trail the Dataset's newest release. */
  source: wikiEntryOwnSourceSchema,
  /**
   * A Workshop entry's editions of earlier releases, newest release first:
   * one per available release older than `source` that a listed document was
   * written from. Absent when there is none. Lists, search and links show
   * `document` only; an entry page offers these beside it.
   */
  editions: z.array(wikiDatasetEntryEditionSchema).min(1).optional(),
}).superRefine((summary, context) => {
  if (summary.editions === undefined) return;
  if (summary.source.kind !== 'workshop') {
    context.addIssue({ code: 'custom', path: ['editions'], message: 'Only a Workshop entry has editions' });
  }
  const versions = new Set([summary.source.version]);
  summary.editions.forEach(({ source }, index) => {
    if (versions.has(source.version)) {
      context.addIssue({ code: 'custom', path: ['editions', index], message: 'An entry has one document per release' });
    }
    versions.add(source.version);
  });
});
export type WikiDatasetEntrySummary = z.infer<typeof wikiDatasetEntrySummarySchema>;

/** Every document a summary references: the entry's own, then its editions'. */
export function wikiDatasetEntryDocuments(summary: WikiDatasetEntrySummary): WikiResourceRevision[] {
  return [summary.document, ...(summary.editions ?? []).map(({ document }) => document)];
}

/**
 * One search artifact at `wiki:search:<resource>:<scope>`: the scope's
 * native Orama index or its document set, in the existing search formats.
 */
export const wikiDatasetSearchReferenceSchema = z.object({
  scope: z.string().regex(WIKI_SEARCH_SCOPE_PATTERN),
  kind: z.enum(WIKI_DATASET_SEARCH_KINDS),
  resource: wikiResourceRevisionSchema,
});
export type WikiDatasetSearchReference = z.infer<typeof wikiDatasetSearchReferenceSchema>;

/**
 * A named Dataset-level resource at `wiki:resource:<resource>`, stored as the
 * bytes of its existing format. Its name identifies that format to readers.
 */
export const wikiDatasetResourceReferenceSchema = z.object({
  name: z.string().regex(WIKI_RESOURCE_NAME_PATTERN),
  resource: wikiResourceRevisionSchema,
});
export type WikiDatasetResourceReference = z.infer<typeof wikiDatasetResourceReferenceSchema>;

/** A Workshop package as a page names it: its ID and the title of its highest available release. */
const wikiWorkshopPackageShape = {
  packageId: z.string().regex(WORKSHOP_PACKAGE_ID_PATTERN),
  title: z.string().min(1),
};

export const wikiDatasetPresentationSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('builtin'),
    /** Registered game version key; Wiki lists the Dataset only when it registers this key. */
    version: z.string().min(1),
  }),
  z.object({ kind: z.literal('workshop'), ...wikiWorkshopPackageShape }),
]);
export type WikiDatasetPresentation = z.infer<typeof wikiDatasetPresentationSchema>;

/**
 * Reports every repeated identity of the list at `path`, at the index it
 * repeats, and at its `field` when the identity is one field of an item.
 */
function refineUnique(
  context: z.RefinementCtx,
  path: readonly PropertyKey[],
  identities: readonly string[],
  message: string,
  field?: string,
): void {
  const seen = new Set<string>();
  identities.forEach((identity, index) => {
    if (seen.has(identity)) {
      context.addIssue({ code: 'custom', path: [...path, index, ...(field === undefined ? [] : [field])], message });
    }
    seen.add(identity);
  });
}

const SEARCH_REFERENCES_UNIQUE = 'Search references must be unique per scope and kind';

function refineUniqueSearchReferences(
  context: z.RefinementCtx,
  path: readonly PropertyKey[],
  references: readonly WikiDatasetSearchReference[],
): void {
  refineUnique(context, path, references.map(({ scope, kind }) => `${scope}:${kind}`), SEARCH_REFERENCES_UNIQUE);
}

export const wikiDatasetManifestDataSchema = z.object({
  datasetId: wikiDatasetIdSchema,
  presentation: wikiDatasetPresentationSchema,
  entries: z.array(wikiDatasetEntrySummarySchema),
  /** Named resources of a builtin Dataset. Workshop Datasets name none: their lists are the catalog's. */
  resources: z.array(wikiDatasetResourceReferenceSchema),
  /** Search artifacts of a builtin Dataset. Workshop Datasets have none: their search is the catalog's. */
  search: z.array(wikiDatasetSearchReferenceSchema),
}).superRefine((manifest, context) => {
  refineUnique(context, ['entries'], manifest.entries.map(({ id }) => id), 'Dataset entry IDs must be unique');
  refineUnique(
    context,
    ['resources'],
    manifest.resources.map(({ name }) => name),
    'Dataset resource names must be unique',
  );
  refineUniqueSearchReferences(context, ['search'], manifest.search);
});
export type WikiDatasetManifest = z.infer<typeof wikiDatasetManifestDataSchema>;

/** `wiki:dataset:<revision>`. */
export const wikiDatasetManifestCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WIKI_DATASET_SCHEMA_VERSION,
  dataSchema: wikiDatasetManifestDataSchema,
});

export const wikiCatalogDatasetSchema = z.object({
  datasetId: wikiDatasetIdSchema,
  source: wikiDatasetSourceKindSchema,
  manifest: wikiResourceRevisionSchema,
});
export type WikiCatalogDataset = z.infer<typeof wikiCatalogDatasetSchema>;

/**
 * `wiki:resource:<revision>` named by a catalog: the Dataset of every Workshop
 * entry the catalog publishes, keyed by entry ID. A Workshop detail route
 * carries no Dataset segment and finds its Dataset here.
 */
export const wikiWorkshopEntryIndexCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WIKI_DATASET_SCHEMA_VERSION,
  dataSchema: z.object({ datasets: z.record(z.string(), wikiDatasetIdSchema) }),
});

/**
 * The packages a Workshop index lists, each once and sorted by package ID in
 * UTF-16 code units. An entry's Dataset ID is `workshopWikiDatasetId` of its
 * package ID.
 */
const wikiWorkshopIndexPackagesSchema = z.array(z.object(wikiWorkshopPackageShape));

function refineWorkshopIndex(
  index: Readonly<{ packages: readonly Readonly<{ packageId: string }>[] }>,
  path: string,
  entries: readonly Readonly<{ id: string; packageId: string }>[],
  context: z.RefinementCtx,
): void {
  const packageIds = index.packages.map(({ packageId }) => packageId);
  refineUnique(context, ['packages'], packageIds, 'Workshop index package IDs must be unique');
  const listed = new Set(packageIds);
  entries.forEach(({ packageId }, position) => {
    if (!listed.has(packageId)) {
      context.addIssue({
        code: 'custom',
        path: [path, position, 'packageId'],
        message: 'A Workshop index entry must name a listed package',
      });
    }
  });
  refineUnique(context, [path], entries.map(({ id }) => id), 'Workshop index entry IDs must be unique');
}

const wikiWorkshopIndexEntryShape = {
  id: wikiEntryIdSchema,
  packageId: z.string().regex(WORKSHOP_PACKAGE_ID_PATTERN),
  title: z.string().min(1),
};

const wikiWorkshopCharacterSummarySchema = z.object({
  ...wikiWorkshopIndexEntryShape,
  /** The document's summary, which a gallery card shows. */
  summary: z.string(),
  /** The document's first image. */
  image: managedImageSchema.optional(),
  /** Left out when the character has no facet. */
  facets: wikiCharacterFacetsSchema.optional(),
  extras: wikiCharacterExtrasSchema.optional(),
});
export type WikiWorkshopCharacterSummary = z.infer<typeof wikiWorkshopCharacterSummarySchema>;

/**
 * `wiki:resource:<revision>` named by a catalog: every public Workshop
 * character, for the gallery, in Dataset and then manifest order.
 */
const wikiWorkshopCharacterIndexDataSchema = z.object({
  packages: wikiWorkshopIndexPackagesSchema,
  characters: z.array(wikiWorkshopCharacterSummarySchema),
}).superRefine((index, context) => refineWorkshopIndex(index, 'characters', index.characters, context));
export type WikiWorkshopCharacterIndex = z.infer<typeof wikiWorkshopCharacterIndexDataSchema>;

export const wikiWorkshopCharacterIndexCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WIKI_DATASET_SCHEMA_VERSION,
  dataSchema: wikiWorkshopCharacterIndexDataSchema,
});

const wikiWorkshopLoreSummarySchema = z.object({
  ...wikiWorkshopIndexEntryShape,
  aliases: wikiEntryTextListSchema,
  category: z.string().min(1),
});
export type WikiWorkshopLoreSummary = z.infer<typeof wikiWorkshopLoreSummarySchema>;

/**
 * `wiki:resource:<revision>` named by a catalog: every public Workshop Lore
 * entry, in Dataset and then manifest order.
 */
const wikiWorkshopLoreIndexDataSchema = z.object({
  packages: wikiWorkshopIndexPackagesSchema,
  lore: z.array(wikiWorkshopLoreSummarySchema),
}).superRefine((index, context) => refineWorkshopIndex(index, 'lore', index.lore, context));
export type WikiWorkshopLoreIndex = z.infer<typeof wikiWorkshopLoreIndexDataSchema>;

export const wikiWorkshopLoreIndexCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WIKI_DATASET_SCHEMA_VERSION,
  dataSchema: wikiWorkshopLoreIndexDataSchema,
});

export const wikiCatalogDataSchema = z.object({
  /** Canonical hash of the selections this catalog projects. */
  fingerprint: wikiResourceRevisionSchema,
  datasets: z.array(wikiCatalogDatasetSchema),
  /** The Workshop entry index; present exactly when the catalog lists a Workshop Dataset. */
  workshopEntries: wikiResourceRevisionSchema.optional(),
  /** The Workshop character index; present exactly when the catalog lists a Workshop Dataset. */
  workshopCharacters: wikiResourceRevisionSchema.optional(),
  /** The Workshop Lore index; present exactly when the catalog lists a Workshop Dataset. */
  workshopLore: wikiResourceRevisionSchema.optional(),
  /**
   * The search of every Workshop entry: a search manifest at
   * `wiki:resource:<manifest>` and its artifacts. Absent while the catalog
   * lists no Workshop Dataset; may be absent while it lists one, when the
   * Workshop entries exceed what one search index admits.
   */
  workshopSearch: z.object({
    manifest: wikiResourceRevisionSchema,
    artifacts: z.array(wikiDatasetSearchReferenceSchema),
  }).superRefine((search, context) => refineUniqueSearchReferences(context, ['artifacts'], search.artifacts))
    .optional(),
}).superRefine((catalog, context) => {
  refineUnique(
    context,
    ['datasets'],
    catalog.datasets.map(({ datasetId }) => datasetId),
    'Catalog Dataset IDs must be unique',
    'datasetId',
  );
  const listsWorkshop = catalog.datasets.some(({ source }) => source === 'workshop');
  for (const field of ['workshopEntries', 'workshopCharacters', 'workshopLore', 'workshopSearch'] as const) {
    const present = catalog[field] !== undefined;
    // Search alone may be absent: the entries can exceed what one index admits.
    if (listsWorkshop ? !present && field !== 'workshopSearch' : present) {
      context.addIssue({
        code: 'custom',
        path: [field],
        message: listsWorkshop
          ? 'A catalog that lists a Workshop Dataset names its Workshop indexes'
          : 'A catalog without Workshop Datasets names no Workshop resource',
      });
    }
  }
});
export type WikiCatalog = z.infer<typeof wikiCatalogDataSchema>;

/** `wiki:catalog:<revision>`. */
export const wikiCatalogCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WIKI_DATASET_SCHEMA_VERSION,
  dataSchema: wikiCatalogDataSchema,
});

/**
 * The catalog pointer: which catalog the Wiki serves. Its authority is the
 * Wiki's catalog pointer Durable Object, which answers it strongly
 * consistently; `wiki:current` in the namespace is a copy the publication
 * Workflow writes after each advance for operator tooling, and no reader
 * renders from it.
 */
export const wikiCurrentPointerCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WIKI_DATASET_SCHEMA_VERSION,
  dataSchema: z.object({ catalog: wikiResourceRevisionSchema }),
});

/**
 * The lineage of the catalog pointer binding's messages between the two
 * independently deployed Workers. It is separate from the Dataset schema:
 * a Dataset shape change republishes KV, a message change follows the
 * deployment order of the binding's two sides.
 */
const WIKI_CATALOG_POINTER_MESSAGE_SCHEMA_VERSION = 1 as const;

/**
 * One compare-and-set of the catalog pointer, from the catalog the writer
 * read (null while nothing is published) to the catalog it published. Sent
 * by the publication Workflow over the Wiki's catalog pointer binding.
 */
export const wikiCatalogPointerAdvanceCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WIKI_CATALOG_POINTER_MESSAGE_SCHEMA_VERSION,
  dataSchema: z.object({
    from: wikiResourceRevisionSchema.nullable(),
    to: wikiResourceRevisionSchema,
  }),
});
export type WikiCatalogPointerAdvance = ReturnType<typeof wikiCatalogPointerAdvanceCodec.encode>['data'];

/**
 * `advanced`: the pointer moved and the Wiki refreshes the affected pages.
 * `current`: it already named the target. `conflict`: it named another
 * catalog than `from`, so the writer read state another writer changed.
 */
export const wikiCatalogPointerAdvanceResultCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WIKI_CATALOG_POINTER_MESSAGE_SCHEMA_VERSION,
  dataSchema: z.object({
    outcome: z.enum(['advanced', 'current', 'conflict']),
    catalog: wikiResourceRevisionSchema.nullable(),
  }),
});
export type WikiCatalogPointerAdvanceResult = ReturnType<typeof wikiCatalogPointerAdvanceResultCodec.encode>['data'];

/**
 * The Wiki's catalog pointer as a Workshop binding calls it. Values cross the
 * boundary as Envelope JSON, decoded by the receiving side: `read` answers
 * `wikiCurrentPointerCodec` JSON or null, `advance` takes
 * `wikiCatalogPointerAdvanceCodec` JSON and answers
 * `wikiCatalogPointerAdvanceResultCodec` JSON.
 */
export type WikiCatalogPointerService = Readonly<{
  read(): Promise<string | null>;
  advance(request: string): Promise<string>;
}>;
