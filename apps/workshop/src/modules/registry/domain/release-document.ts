import { OPENING_PRESETS_PER_PACKAGE, openingPresetContentSchema } from '@daoyuan/catalog/opening/contracts';
import {
  workshopDymodCharacterEntrySchemaV1,
  workshopDymodWorldbookEntitySchemaV1,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/contracts';
import {
  createRegistryLosslessCanonicalWireSchema,
} from '@daoyuan/catalog/embed/protocol/workshop-registry-authority';
import { z } from 'zod';

import {
  WORKSHOP_COVER_ASSET_PATH,
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
  workshopImageBlurDataUrlSchema,
  workshopImageNormalizerVersionSchema,
} from '@/modules/assets/domain';
import {
  assetIdSchema,
  blobIdSchema,
  entryIdSchema,
  normalizedTextSchema,
  packageSummarySchema,
  sha256Schema,
  workshopPackageTagsSchema,
} from '@/modules/content/domain';
import {
  assetPathSchemaV1,
  packageIdentitySchemaV1,
} from '@/modules/content/domain';
import {
  regexEntrySchemaV1,
} from '@/modules/content/domain';
import { draftStylePathSchemaV1 } from '@/modules/content/domain';

import {
  REGISTRY_PREVIEW_MAX_ENTRIES,
  RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
  ReleaseDocumentSchemaVersion,
  addRegistryRelationIssues,
  registryArtifactIdentitySchemaV1,
  registryAssetPathnameSchemaV1,
  registryByteLengthSchema,
  registryRelationMapSchemaV1,
  parseRegistryReleaseLocatorPathnameV1,
} from './snapshot-common';
import {
  identifyRegistryCanonicalJson,
  UnsupportedRegistryWireSchemaVersionError,
  type RegistryCanonicalIdentity,
} from './snapshot-codec';

const releaseDocumentEntrySchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('worldbook'),
    defaultEnabled: z.boolean(),
    content: workshopDymodWorldbookEntitySchemaV1,
  }).superRefine((entry, context) => {
    if (entry.defaultEnabled !== entry.content.worldbook.enabled) {
      context.addIssue({
        code: 'custom',
        path: ['defaultEnabled'],
        message: 'Worldbook default must match its normalized release body',
      });
    }
  }),
  z.strictObject({
    type: z.literal('character'),
    defaultEnabled: z.boolean(),
    content: workshopDymodCharacterEntrySchemaV1,
  }).superRefine((entry, context) => {
    if (entry.defaultEnabled !== entry.content.worldbook.enabled) {
      context.addIssue({
        code: 'custom',
        path: ['defaultEnabled'],
        message: 'Character default must match its normalized Worldbook body',
      });
    }
  }),
  z.strictObject({
    type: z.literal('regex'),
    defaultEnabled: z.boolean(),
    content: regexEntrySchemaV1,
  }).superRefine((entry, context) => {
    if (entry.defaultEnabled === entry.content.disabled) {
      context.addIssue({
        code: 'custom',
        path: ['defaultEnabled'],
        message: 'Regex default must be the inverse of its disabled release body',
      });
    }
  }),
]);

const releaseDocumentAssetBaseSchema = z.strictObject({
  label: normalizedTextSchema
    .min(1)
    .max(256)
    .refine((value) => value === value.trim(), 'Asset label must be canonical'),
  path: assetPathSchemaV1,
  pathname: registryAssetPathnameSchemaV1,
  blobId: blobIdSchema,
  sha256: sha256Schema,
  byteLength: registryByteLengthSchema.max(WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES),
  mediaType: z.literal('image/webp'),
  width: z.number().int().positive().max(WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE).safe(),
  height: z.number().int().positive().max(WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE).safe(),
}).superRefine((asset, context) => {
  if (asset.blobId !== `sha256:${asset.sha256}`) {
    context.addIssue({
      code: 'custom',
      path: ['blobId'],
      message: 'ReleaseDocument asset Blob ID must match its SHA-256',
    });
  }
  if (
    parseRegistryReleaseLocatorPathnameV1(asset.pathname)?.assetSha256
      !== asset.sha256
  ) {
    context.addIssue({
      code: 'custom',
      path: ['pathname'],
      message: 'ReleaseDocument asset pathname must contain its SHA-256',
    });
  }
});

const releaseDocumentObjectBaseShape = {
  package: packageIdentitySchemaV1,
  summary: packageSummarySchema,
  tags: workshopPackageTagsSchema,
  artifact: registryArtifactIdentitySchemaV1,
  dependencies: registryRelationMapSchemaV1,
  conflicts: registryRelationMapSchemaV1,
  entries: z.record(entryIdSchema, releaseDocumentEntrySchema)
    .refine(
      (entries) => Object.keys(entries).length > 0,
      'ReleaseDocument must contain at least one entry',
    )
    .refine(
      (entries) => Object.keys(entries).length <= REGISTRY_PREVIEW_MAX_ENTRIES,
      `ReleaseDocument cannot contain more than ${REGISTRY_PREVIEW_MAX_ENTRIES} entries`,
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
  document: Readonly<{
    package: z.infer<typeof packageIdentitySchemaV1>;
    dependencies: Readonly<Record<string, string>>;
    conflicts: Readonly<Record<string, string>>;
    entries: Readonly<Record<string, z.infer<typeof releaseDocumentEntrySchema>>>;
    ordering: Readonly<{
      worldbookOrder: readonly string[];
      regexOrder: readonly string[];
      styleOrder: readonly string[];
    }>;
    styles: Readonly<Record<string, string>>;
    assets: Readonly<Record<string, Readonly<{
      path: string;
      pathname: string;
    }>>>;
  }>,
  context: z.RefinementCtx,
  current = false,
): void {
  addRegistryRelationIssues({
    packageId: document.package.id,
    dependencies: document.dependencies,
    conflicts: document.conflicts,
  }, context, [], !current || Object.keys(document.entries).length > 0);

  const worldbookEntryIds: string[] = [];
  const regexEntryIds: string[] = [];
  for (const [entryId, entry] of Object.entries(document.entries)) {
    (entry.type === 'regex' ? regexEntryIds : worldbookEntryIds).push(entryId);
  }
  addExactPermutationIssues(
    document.ordering.worldbookOrder,
    worldbookEntryIds,
    ['ordering', 'worldbookOrder'],
    context,
  );
  addExactPermutationIssues(
    document.ordering.regexOrder,
    regexEntryIds,
    ['ordering', 'regexOrder'],
    context,
  );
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

export const releaseDocumentAssetSchemaV1 = z.strictObject({
  ...releaseDocumentAssetBaseSchema.shape,
  normalizerVersion: workshopImageNormalizerVersionSchema,
  blurDataURL: workshopImageBlurDataUrlSchema,
});

const releaseDocumentObjectSchemaV1 = z.strictObject({
  ...releaseDocumentObjectBaseShape,
  schemaVersion: z.literal(1),
  assets: z.record(assetIdSchema, releaseDocumentAssetSchemaV1),
}).superRefine((document, context) => {
  addReleaseDocumentIssues(document, context);
});

export const releaseDocumentWireSchemaV1 =
  createRegistryLosslessCanonicalWireSchema(
    releaseDocumentObjectSchemaV1,
    { maxCanonicalByteLength: RELEASE_DOCUMENT_MAX_CANONICAL_BYTES },
  );

const releaseDocumentObjectSchemaV2 = z.strictObject({
  ...releaseDocumentObjectBaseShape,
  schemaVersion: z.literal(ReleaseDocumentSchemaVersion),
  entries: z.record(entryIdSchema, releaseDocumentEntrySchema).refine(entries => Object.keys(entries).length <= REGISTRY_PREVIEW_MAX_ENTRIES),
  openingPresets: z.record(entryIdSchema, openingPresetContentSchema).refine(presets => Object.keys(presets).length <= OPENING_PRESETS_PER_PACKAGE, 'Too many opening presets in one release'),
  ordering: releaseDocumentObjectBaseShape.ordering.extend({ openingPresetOrder: z.array(entryIdSchema) }),
  assets: z.record(assetIdSchema, releaseDocumentAssetSchemaV1),
}).superRefine((document, context) => {
  addReleaseDocumentIssues(document, context, true);
  if (Object.keys(document.entries).length + Object.keys(document.openingPresets).length === 0) {
    context.addIssue({ code: 'custom', path: ['entries'], message: 'ReleaseDocument must contain runtime entries or opening presets' });
  }
  addExactPermutationIssues(document.ordering.openingPresetOrder, Object.keys(document.openingPresets), ['ordering', 'openingPresetOrder'], context);
});
export const releaseDocumentWireSchemaV2 = createRegistryLosslessCanonicalWireSchema(
  releaseDocumentObjectSchemaV2, { maxCanonicalByteLength: RELEASE_DOCUMENT_MAX_CANONICAL_BYTES },
);
export type ReleaseDocumentWireV2 = z.infer<typeof releaseDocumentWireSchemaV2>;
export type ReleaseDocumentPersistedWire = ReleaseDocumentWireV1 | ReleaseDocumentWireV2;

export const releaseDocumentPersistedWireSchema = z.union([releaseDocumentWireSchemaV1, releaseDocumentWireSchemaV2]);

export type ReleaseDocumentEntryV1 = z.infer<typeof releaseDocumentEntrySchema>;
export type ReleaseDocumentAssetV1 = z.infer<typeof releaseDocumentAssetSchemaV1>;
export type ReleaseDocumentWireV1 = z.infer<typeof releaseDocumentWireSchemaV1>;
export type ReleaseDocumentAsset = ReleaseDocumentAssetV1;
export type ReleaseDocument = ReleaseDocumentWireV2;
export type ReleaseDocumentWireSchemaVersion = 1 | 2;

export { WORKSHOP_COVER_ASSET_PATH };

export function releaseDocumentAssetEntries(
  document: ReleaseDocument,
): Array<[string, ReleaseDocumentAsset]> {
  const assets: Readonly<Record<string, ReleaseDocumentAsset>> = document.assets;
  return Object.entries(assets);
}

function decodePersistedReleaseDocument(input: unknown): ReleaseDocumentWireV1 | ReleaseDocumentWireV2 {
  const parsed = releaseDocumentPersistedWireSchema.safeParse(input);
  if (parsed.success) return parsed.data;
  const schemaVersion = z.object({
    schemaVersion: z.number().int().positive(),
  }).safeParse(input);
  if (
    schemaVersion.success
    && schemaVersion.data.schemaVersion !== 1
    && schemaVersion.data.schemaVersion !== ReleaseDocumentSchemaVersion
  ) {
    throw new UnsupportedRegistryWireSchemaVersionError(
      'release-document',
      schemaVersion.data.schemaVersion,
    );
  }
  return releaseDocumentPersistedWireSchema.parse(input);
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
    current: document.schemaVersion === 1 ? { ...document, schemaVersion: 2 as const, openingPresets: {}, ordering: { ...document.ordering, openingPresetOrder: [] } } : document,
  });
}

export function decodeReleaseDocumentWire(input: unknown): ReleaseDocument {
  return decodeReleaseDocumentVersionedWire(input).current;
}

export function identifyReleaseDocument(
  input: unknown,
): Promise<RegistryCanonicalIdentity> {
  return identifyRegistryCanonicalJson(releaseDocumentPersistedWireSchema, input);
}

export function releaseDocumentCounts(document: ReleaseDocument) {
  let worldbookEntries = 0;
  let characterEntries = 0;
  let regexEntries = 0;
  for (const entry of Object.values(document.entries)) {
    if (entry.type === 'worldbook') worldbookEntries += 1;
    else if (entry.type === 'character') characterEntries += 1;
    else regexEntries += 1;
  }
  return {
    dependencies: Object.keys(document.dependencies).length,
    conflicts: Object.keys(document.conflicts).length,
    worldbookEntries,
    characterEntries,
    regexEntries,
    openingPresets: Object.keys(document.openingPresets).length,
    styles: Object.keys(document.styles).length,
    assets: Object.keys(document.assets).length,
  } as const;
}
