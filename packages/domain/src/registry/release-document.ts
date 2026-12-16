import { OPENING_PRESETS_PER_PACKAGE, openingPresetContentSchema } from '@daoyuan/domain/opening/contracts';
import {
  workshopReleaseDocumentEntrySchemaAt,
  workshopReleaseDocumentEntrySchemaV1,
  workshopDymodImageNormalizerVersionSchemaV1,
} from '@daoyuan/domain/dymod/contracts';
import {
  createRegistryLosslessCanonicalWireSchema,
} from '@daoyuan/domain/registry/authority';
import { z } from 'zod';

import {
  refineNormalizedImageBlobId,
  workshopImageBlurDataUrlSchema,
  workshopNormalizedImageByteLengthSchema,
  workshopNormalizedImageEdgeSchema,
  workshopNormalizedImageMediaTypeSchema,
} from '@daoyuan/domain/normalized-image';
import {
  assetIdSchema,
  blobIdSchema,
  entryIdSchema,
  packageSummarySchema,
  sha256Schema,
  assetPathSchemaV1,
} from '@daoyuan/domain/mod-content/primitives';
import { normalizedTextSchema } from '@daoyuan/schema/text';
import {
  workshopPackageTagsSchema,
} from '@daoyuan/domain/dymod/package-tags';
import { packageIdentitySchemaV1 } from '@daoyuan/domain/mod-content/manifest';
import {
  addWorkshopReplacementOwnerIssues,
  byWorkshopEntryContentVersion,
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  lowerWorkshopEntryOperations,
  lowerWorkshopEntryOrdering,
  normalizeWorkshopEntryOrdering,
  withWorkshopEntryOperations,
  workshopEntryKindsAt,
  workshopEntryOrderingKeysAt,
  workshopEntryOrderingShapeAt,
  type WorkshopEntryContentVersion,
  type WorkshopEntryKindAt,
} from '@daoyuan/domain/entry-content';
import { workshopEntryOrderingKey } from '@daoyuan/domain/entry-content/facts';
import { lowerDownlevelExactly, type DownlevelVersion } from '@daoyuan/schema/versioned-envelope';
import { draftStylePathSchemaV1 } from '@daoyuan/domain/mod-content/draft';

import {
  ReleaseDocumentSchemaVersion,
  addRegistryRelationIssues,
  registryArtifactIdentitySchemaV1,
  registryRelationMapSchemaV1,
  parseRegistryImageLocatorPathname,
} from './snapshot-common';
import {
  workshopDymodReleaseAssetPathnameSchemaV1,
  workshopDymodReleaseAssetPathnameSchemaV2,
} from '@daoyuan/content/workshop-identity/release-object-pathname';
import {
  RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
  RELEASE_DOCUMENT_MAX_ENTRIES,
} from '@daoyuan/domain/registry/snapshot-limits';
import {
  identifyRegistryCanonicalJson,
  UnsupportedRegistryWireSchemaVersionError,
  type RegistryCanonicalIdentity,
} from './snapshot-codec';

/** Kinds of every readable entry-content version. */
type WorkshopEntryKind = WorkshopEntryKindAt<WorkshopEntryContentVersion>;

const releaseDocumentAssetBaseShape = {
  label: normalizedTextSchema
    .min(1)
    .max(256)
    .refine((value) => value === value.trim(), 'Asset label must be canonical'),
  path: assetPathSchemaV1,
  pathname: workshopDymodReleaseAssetPathnameSchemaV1,
  blobId: blobIdSchema,
  sha256: sha256Schema,
  byteLength: workshopNormalizedImageByteLengthSchema,
  mediaType: workshopNormalizedImageMediaTypeSchema,
  width: workshopNormalizedImageEdgeSchema,
  height: workshopNormalizedImageEdgeSchema,
} as const;

function addReleaseDocumentAssetIssues(
  asset: Readonly<{ blobId: string; sha256: string; pathname: string }>,
  context: z.RefinementCtx,
): void {
  refineNormalizedImageBlobId(asset, context);
  if (parseRegistryImageLocatorPathname(asset.pathname)?.assetSha256 !== asset.sha256) {
    context.addIssue({
      code: 'custom',
      path: ['pathname'],
      message: 'ReleaseDocument asset pathname must contain its SHA-256',
    });
  }
}

const releaseDocumentObjectBaseShape = {
  package: packageIdentitySchemaV1,
  summary: packageSummarySchema,
  tags: workshopPackageTagsSchema,
  artifact: registryArtifactIdentitySchemaV1,
  dependencies: registryRelationMapSchemaV1,
  conflicts: registryRelationMapSchemaV1,
  entries: z.record(entryIdSchema, workshopReleaseDocumentEntrySchemaV1)
    .refine(
      (entries) => Object.keys(entries).length > 0,
      'ReleaseDocument must contain at least one entry',
    )
    .refine(
      (entries) => Object.keys(entries).length <= RELEASE_DOCUMENT_MAX_ENTRIES,
      `ReleaseDocument cannot contain more than ${RELEASE_DOCUMENT_MAX_ENTRIES} entries`,
    ),
  ordering: z.strictObject({
    worldbookOrder: z.array(entryIdSchema),
    regexOrder: z.array(entryIdSchema),
    styleOrder: z.array(draftStylePathSchemaV1),
  }),
  readme: normalizedTextSchema.nullable(),
  styles: z.record(draftStylePathSchemaV1, normalizedTextSchema),
} as const;

function addReleaseDocumentIssues(
  version: WorkshopEntryContentVersion,
  document: Readonly<{
    package: z.infer<typeof packageIdentitySchemaV1>;
    dependencies: Readonly<Record<string, string>>;
    conflicts: Readonly<Record<string, string>>;
    entries: Readonly<Record<string, Readonly<{
      type: WorkshopEntryKind;
      operation?: 'add' | 'replace';
      target?: Readonly<{ packageId: string; entryId: string }>;
    }>>>;
    ordering: Readonly<{ styleOrder: readonly string[] } & Partial<Record<string, readonly string[]>>>;
    styles: Readonly<Record<string, string>>;
    assets: Readonly<Record<string, Readonly<{
      path: string;
      pathname: string;
    }>>>;
  }>,
  context: z.RefinementCtx,
  current = false,
): void {
  addWorkshopReplacementOwnerIssues({
    packageId: document.package.id,
    dependencies: document.dependencies,
    entries: document.entries,
  }, context);
  addRegistryRelationIssues({
    packageId: document.package.id,
    dependencies: document.dependencies,
    conflicts: document.conflicts,
  }, context, [], !current || Object.keys(document.entries).length > 0);

  // Each entry ordering of the document's entry-content version, over its
  // additions: a replacement has no ordering slot of its own.
  for (const key of workshopEntryOrderingKeysAt(version)) {
    addExactPermutationIssues(
      document.ordering[key] ?? [],
      Object.entries(document.entries)
        .filter(([, entry]) => entry.operation !== 'replace' && workshopEntryOrderingKey(entry.type) === key)
        .map(([entryId]) => entryId),
      ['ordering', key],
      context,
    );
  }
  addExactPermutationIssues(
    document.ordering.styleOrder,
    Object.keys(document.styles),
    ['ordering', 'styleOrder'],
    context,
  );

  const assetPathnames = new Set<string>();
  const assetVirtualPaths = new Set<string>();
  for (const [assetId, asset] of Object.entries(document.assets)) {
    if (assetPathnames.has(asset.pathname)) {
      context.addIssue({
        code: 'custom',
        path: ['assets', assetId, 'pathname'],
        message: 'ReleaseDocument asset pathnames must be unique',
      });
    }
    assetPathnames.add(asset.pathname);
    if (assetVirtualPaths.has(asset.path)) {
      context.addIssue({
        code: 'custom',
        path: ['assets', assetId, 'path'],
        message: 'ReleaseDocument asset virtual paths must be unique',
      });
    }
    assetVirtualPaths.add(asset.path);
  }
}

function addExactPermutationIssues(
  actual: readonly string[],
  expected: readonly string[],
  path: readonly PropertyKey[],
  context: z.RefinementCtx,
): void {
  const actualSet = new Set(actual);
  const expectedSet = new Set(expected);
  if (
    actualSet.size !== actual.length
    || actualSet.size !== expectedSet.size
    || [...actualSet].some((value) => !expectedSet.has(value))
  ) {
    context.addIssue({
      code: 'custom',
      path: [...path],
      message: 'ReleaseDocument ordering must be an exact permutation',
    });
  }
}

/** ReleaseDocument v1–v3 name each image by its release (V1 pathname). */
const releaseDocumentAssetSchemaV1 = z.strictObject({
  ...releaseDocumentAssetBaseShape,
  normalizerVersion: workshopDymodImageNormalizerVersionSchemaV1,
  blurDataURL: workshopImageBlurDataUrlSchema,
}).superRefine(addReleaseDocumentAssetIssues);

/** ReleaseDocument v4 names each image by its package-shared V2 pathname. */
const releaseDocumentAssetSchemaV4 = z.strictObject({
  ...releaseDocumentAssetBaseShape,
  pathname: workshopDymodReleaseAssetPathnameSchemaV2,
  normalizerVersion: workshopDymodImageNormalizerVersionSchemaV1,
  blurDataURL: workshopImageBlurDataUrlSchema,
}).superRefine(addReleaseDocumentAssetIssues);

const releaseDocumentObjectSchemaV1 = z.strictObject({
  ...releaseDocumentObjectBaseShape,
  schemaVersion: z.literal(1),
  assets: z.record(assetIdSchema, releaseDocumentAssetSchemaV1),
}).superRefine((document, context) => {
  addReleaseDocumentIssues(1, document, context);
});

export const releaseDocumentWireSchemaV1 =
  createRegistryLosslessCanonicalWireSchema(
    releaseDocumentObjectSchemaV1,
    { maxCanonicalByteLength: RELEASE_DOCUMENT_MAX_CANONICAL_BYTES },
  );

const releaseDocumentObjectSchemaV2 = z.strictObject({
  ...releaseDocumentObjectBaseShape,
  schemaVersion: z.literal(2),
  entries: z.record(entryIdSchema, workshopReleaseDocumentEntrySchemaV1).refine(entries => Object.keys(entries).length <= RELEASE_DOCUMENT_MAX_ENTRIES),
  openingPresets: z.record(entryIdSchema, openingPresetContentSchema).refine(presets => Object.keys(presets).length <= OPENING_PRESETS_PER_PACKAGE, 'Too many opening presets in one release'),
  ordering: releaseDocumentObjectBaseShape.ordering.extend({ openingPresetOrder: z.array(entryIdSchema) }),
  assets: z.record(assetIdSchema, releaseDocumentAssetSchemaV1),
}).superRefine((document, context) => {
  addReleaseDocumentIssues(1, document, context, true);
  addRuntimeOrPresetIssues(document, context);
});
export const releaseDocumentWireSchemaV2 = createRegistryLosslessCanonicalWireSchema(
  releaseDocumentObjectSchemaV2, { maxCanonicalByteLength: RELEASE_DOCUMENT_MAX_CANONICAL_BYTES },
);

function addRuntimeOrPresetIssues(
  document: Readonly<{
    entries: Readonly<Record<string, unknown>>;
    openingPresets: Readonly<Record<string, unknown>>;
    ordering: Readonly<{ openingPresetOrder: readonly string[] }>;
  }>,
  context: z.RefinementCtx,
): void {
  if (Object.keys(document.entries).length + Object.keys(document.openingPresets).length === 0) {
    context.addIssue({ code: 'custom', path: ['entries'], message: 'ReleaseDocument must contain runtime entries or opening presets' });
  }
  addExactPermutationIssues(document.ordering.openingPresetOrder, Object.keys(document.openingPresets), ['ordering', 'openingPresetOrder'], context);
}

/**
 * ReleaseDocument v3 and v4 at one entry-content version, beside Manifest v3
 * and v4: the tag decides its entry kinds and orderings, and the version
 * decides where its images are (v3 release-keyed, v4 package-shared).
 */
function releaseDocumentObjectSchemaAt<V extends WorkshopEntryContentVersion, S extends 3 | 4>(version: V, schemaVersion: S) {
  return z.strictObject({
    ...releaseDocumentObjectBaseShape,
    schemaVersion: z.literal(schemaVersion),
    contentVersion: z.literal(version),
    entries: z.record(entryIdSchema, workshopReleaseDocumentEntrySchemaAt(version))
      .refine(entries => Object.keys(entries).length <= RELEASE_DOCUMENT_MAX_ENTRIES),
    openingPresets: z.record(entryIdSchema, openingPresetContentSchema).refine(presets => Object.keys(presets).length <= OPENING_PRESETS_PER_PACKAGE, 'Too many opening presets in one release'),
    // Typed over every version, so the refinements accept each member.
    ordering: z.strictObject({
      ...workshopEntryOrderingShapeAt<WorkshopEntryContentVersion>(version),
      styleOrder: z.array(draftStylePathSchemaV1),
      openingPresetOrder: z.array(entryIdSchema),
    }),
    assets: z.record(assetIdSchema, schemaVersion === 4 ? releaseDocumentAssetSchemaV4 : releaseDocumentAssetSchemaV1),
  }).superRefine((document, context) => {
    addReleaseDocumentIssues(version, document, context, true);
    addRuntimeOrPresetIssues(document, context);
  });
}
const releaseDocumentObjectSchemaV3 = byWorkshopEntryContentVersion(version => releaseDocumentObjectSchemaAt(version, 3));
const releaseDocumentObjectSchemaV4 = byWorkshopEntryContentVersion(version => releaseDocumentObjectSchemaAt(version, ReleaseDocumentSchemaVersion));
export const releaseDocumentWireSchemaV3 = createRegistryLosslessCanonicalWireSchema(
  releaseDocumentObjectSchemaV3,
  { maxCanonicalByteLength: RELEASE_DOCUMENT_MAX_CANONICAL_BYTES },
);
export const releaseDocumentWireSchemaV4 = createRegistryLosslessCanonicalWireSchema(
  releaseDocumentObjectSchemaV4,
  { maxCanonicalByteLength: RELEASE_DOCUMENT_MAX_CANONICAL_BYTES },
);
const releaseDocumentCurrentObjectSchema = releaseDocumentObjectSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, ReleaseDocumentSchemaVersion);
type ReleaseDocumentWireV2 = z.infer<typeof releaseDocumentWireSchemaV2>;
type ReleaseDocumentWireV3 = z.infer<typeof releaseDocumentWireSchemaV3>;
type ReleaseDocumentWireV4 = z.infer<typeof releaseDocumentWireSchemaV4>;
export type ReleaseDocumentPersistedWire = ReleaseDocumentWireV1 | ReleaseDocumentWireV2 | ReleaseDocumentWireV3 | ReleaseDocumentWireV4;

export const releaseDocumentPersistedWireSchema = createRegistryLosslessCanonicalWireSchema(
  z.discriminatedUnion('schemaVersion', [
    releaseDocumentObjectSchemaV1, releaseDocumentObjectSchemaV2, releaseDocumentObjectSchemaV3, releaseDocumentObjectSchemaV4,
  ]),
  { maxCanonicalByteLength: RELEASE_DOCUMENT_MAX_CANONICAL_BYTES },
);

/** Entries representable by the shipped v1/v2 contracts; they never include scripts. */
export type ReleaseDocumentEntryV1 = z.infer<typeof workshopReleaseDocumentEntrySchemaV1>;
type ReleaseDocumentAssetV1 = z.infer<typeof releaseDocumentAssetSchemaV1>;
export type ReleaseDocumentWireV1 = z.infer<typeof releaseDocumentWireSchemaV1>;
type ReleaseDocumentAsset = ReleaseDocumentAssetV1;
/**
 * A verified ReleaseDocument read as current: every entry ordering present,
 * the signed entry-content tag kept (shipped v1/v2 are entry-content 1).
 * `schemaVersion` keeps where its images are: 3 for the release-keyed
 * documents (v1–v3), 4 for the package-shared ones.
 */
export type ReleaseDocument = Omit<z.infer<typeof releaseDocumentCurrentObjectSchema>, 'contentVersion' | 'schemaVersion'>
  & Readonly<{ schemaVersion: 3 | typeof ReleaseDocumentSchemaVersion; contentVersion: WorkshopEntryContentVersion }>;
export type ReleaseDocumentEntry = ReleaseDocument['entries'][string];
export type ReleaseDocumentWireSchemaVersion = 1 | 2 | 3 | 4;

export function releaseDocumentAssetEntries(
  document: ReleaseDocument,
): Array<[string, ReleaseDocumentAsset]> {
  const assets: Readonly<Record<string, ReleaseDocumentAsset>> = document.assets;
  return Object.entries(assets);
}

function decodePersistedReleaseDocument(input: unknown): ReleaseDocumentPersistedWire {
  const parsed = releaseDocumentPersistedWireSchema.safeParse(input);
  if (parsed.success) return parsed.data;
  const schemaVersion = z.object({
    schemaVersion: z.number().int().positive(),
  }).safeParse(input);
  if (
    schemaVersion.success
    && schemaVersion.data.schemaVersion !== 1
    && schemaVersion.data.schemaVersion !== 2
    && schemaVersion.data.schemaVersion !== 3
    && schemaVersion.data.schemaVersion !== ReleaseDocumentSchemaVersion
  ) {
    throw new UnsupportedRegistryWireSchemaVersionError(
      'release-document',
      schemaVersion.data.schemaVersion,
    );
  }
  throw parsed.error;
}

export function decodeReleaseDocumentVersionedWire(
  input: unknown,
): Readonly<{
  sourceSchemaVersion: ReleaseDocumentWireSchemaVersion;
  current: ReleaseDocument;
}> {
  const document = decodePersistedReleaseDocument(input);
  return Object.freeze({
    sourceSchemaVersion: document.schemaVersion,
    current: normalizeReleaseDocument(document),
  });
}

/**
 * Historical documents gain empty preset collections and every current entry
 * ordering. Call only after the original bytes passed their canonical, hash
 * and length checks.
 */
function normalizeReleaseDocument(document: ReleaseDocumentPersistedWire): ReleaseDocument {
  // An entry published under a version without operations is an addition.
  const entries = withWorkshopEntryOperations(document.entries);
  if (document.schemaVersion === 3 || document.schemaVersion === ReleaseDocumentSchemaVersion) {
    return { ...document, entries, ordering: normalizeWorkshopEntryOrdering(document.ordering) } as ReleaseDocument;
  }
  return {
    ...document,
    entries,
    schemaVersion: 3,
    contentVersion: 1,
    openingPresets: document.schemaVersion === 2 ? document.openingPresets : {},
    ordering: normalizeWorkshopEntryOrdering({
      ...document.ordering,
      openingPresetOrder: document.schemaVersion === 2 ? document.ordering.openingPresetOrder : [],
    }),
  } as ReleaseDocument;
}

function readBackReleaseDocument(wire: unknown) {
  try {
    return { success: true as const, data: decodeReleaseDocumentWire(wire) };
  } catch {
    return { success: false as const };
  }
}

/**
 * Down-level ReleaseDocument v2, beside Manifest v2: what Scripts runtimes
 * released before script support read. It represents entry-content 1 exactly.
 */
const releaseDocumentDownlevelV2: DownlevelVersion<ReleaseDocument, 2, ReleaseDocumentWireV2> = {
  schemaVersion: 2,
  schema: releaseDocumentWireSchemaV2,
  lower: ({ contentVersion: ignoredContentVersion, ordering, entries, ...document }) => {
    return {
      ...document,
      // A document holding a replacement keeps its entries, which v2 then rejects.
      entries: lowerWorkshopEntryOperations(entries, 1) ?? entries,
      schemaVersion: 2,
      ordering: lowerWorkshopEntryOrdering(ordering, 1),
    };
  },
};

/**
 * Encodes at the version of the signed Manifest it accompanies, never
 * re-choosing: v4 or v3 under the document's tag, or v2 when it represents
 * the document exactly. Each version's schema admits only its own image
 * pathname layout, so a document cannot move between v3 and v4.
 */
export function encodeReleaseDocumentWireAt(
  schemaVersion: 2 | 3 | typeof ReleaseDocumentSchemaVersion,
  document: ReleaseDocument,
): ReleaseDocumentWireV2 | ReleaseDocumentWireV3 | ReleaseDocumentWireV4 {
  if (schemaVersion !== 2) {
    if (document.schemaVersion !== schemaVersion) {
      throw new TypeError(`ReleaseDocument v${schemaVersion} cannot represent this document exactly`);
    }
    return (schemaVersion === 3 ? releaseDocumentWireSchemaV3 : releaseDocumentWireSchemaV4).parse({
      ...document,
      entries: lowerWorkshopEntryOperations(document.entries, document.contentVersion) ?? document.entries,
      ordering: lowerWorkshopEntryOrdering(document.ordering, document.contentVersion),
    });
  }
  const lowered = lowerDownlevelExactly(releaseDocumentDownlevelV2, document, readBackReleaseDocument);
  if (!lowered.success) throw new TypeError('ReleaseDocument v2 cannot represent this document exactly');
  return lowered.data;
}

export function decodeReleaseDocumentWire(input: unknown): ReleaseDocument {
  return decodeReleaseDocumentVersionedWire(input).current;
}

export function identifyReleaseDocument(
  input: unknown,
): Promise<RegistryCanonicalIdentity> {
  return identifyRegistryCanonicalJson(releaseDocumentPersistedWireSchema, input);
}

/** Index count key of one entry kind. */
export function registryEntryCountKey<Kind extends WorkshopEntryKind>(kind: Kind): `${Kind}Entries` {
  return `${kind}Entries`;
}

export function releaseDocumentCounts(document: ReleaseDocument) {
  const entries = Object.fromEntries(workshopEntryKindsAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION)
    .map((kind) => [registryEntryCountKey(kind), 0])) as Record<`${WorkshopEntryKind}Entries`, number>;
  for (const entry of Object.values(document.entries)) entries[registryEntryCountKey(entry.type)] += 1;
  return {
    dependencies: Object.keys(document.dependencies).length,
    conflicts: Object.keys(document.conflicts).length,
    ...entries,
    openingPresets: Object.keys(document.openingPresets).length,
    styles: Object.keys(document.styles).length,
    assets: Object.keys(document.assets).length,
  } as const;
}
