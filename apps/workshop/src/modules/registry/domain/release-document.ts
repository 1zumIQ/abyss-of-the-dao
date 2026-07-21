import { z } from 'zod';

import {
  WORKSHOP_IMAGE_NORMALIZER_VERSION,
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
} from '@/modules/assets/domain';
import {
  assetIdSchema,
  assetPathSchemaV1,
  blobIdSchema,
  characterEntrySchemaV1,
  draftStylePathSchemaV1,
  entryIdSchema,
  normalizedTextSchema,
  packageIdentitySchemaV1,
  packageSummarySchema,
  regexEntrySchemaV1,
  sha256Schema,
  worldbookEntrySchemaV1,
} from '@/modules/content/domain';

import {
  REGISTRY_PREVIEW_MAX_ENTRIES,
  RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
  ReleaseDocumentSchemaVersion,
  addRegistryRelationIssues,
  registryArtifactIdentitySchemaV1,
  registryAssetPathnameSchemaV1,
  registryByteLengthSchema,
  registryRelationMapSchemaV1,
} from './snapshot-common';
import {
  createLosslessCanonicalWireSchema,
  decodeCurrentRegistryWire,
  identifyRegistryCanonicalJson,
  type RegistryCanonicalIdentity,
} from './snapshot-codec';

const releaseDocumentEntrySchemaV1 = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('worldbook'),
    defaultEnabled: z.boolean(),
    content: worldbookEntrySchemaV1,
  }).superRefine((entry, context) => {
    if (entry.defaultEnabled !== entry.content.enabled) {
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
    content: characterEntrySchemaV1,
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

export const releaseDocumentAssetSchemaV1 = z.strictObject({
  label: normalizedTextSchema
    .min(1)
    .max(256)
    .refine((value) => value === value.trim(), 'Asset label must be canonical'),
  path: assetPathSchemaV1,
  pathname: registryAssetPathnameSchemaV1,
  normalizerVersion: z.literal(WORKSHOP_IMAGE_NORMALIZER_VERSION),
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
  if (!asset.pathname.endsWith(`/assets/${asset.sha256}.webp`)) {
    context.addIssue({
      code: 'custom',
      path: ['pathname'],
      message: 'ReleaseDocument asset pathname must contain its SHA-256',
    });
  }
});

const releaseDocumentObjectSchemaV1 = z.strictObject({
  schemaVersion: z.literal(ReleaseDocumentSchemaVersion),
  package: packageIdentitySchemaV1,
  summary: packageSummarySchema,
  artifact: registryArtifactIdentitySchemaV1,
  dependencies: registryRelationMapSchemaV1,
  conflicts: registryRelationMapSchemaV1,
  entries: z.record(entryIdSchema, releaseDocumentEntrySchemaV1)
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
  assets: z.record(assetIdSchema, releaseDocumentAssetSchemaV1),
}).superRefine((document, context) => {
  addRegistryRelationIssues({
    packageId: document.package.id,
    dependencies: document.dependencies,
    conflicts: document.conflicts,
  }, context);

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
});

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

export const releaseDocumentWireSchemaV1 = createLosslessCanonicalWireSchema(
  releaseDocumentObjectSchemaV1,
  { maxCanonicalByteLength: RELEASE_DOCUMENT_MAX_CANONICAL_BYTES },
);

export type ReleaseDocumentEntryV1 = z.infer<typeof releaseDocumentEntrySchemaV1>;
export type ReleaseDocumentAssetV1 = z.infer<typeof releaseDocumentAssetSchemaV1>;
export type ReleaseDocumentWireV1 = z.infer<typeof releaseDocumentWireSchemaV1>;
export type ReleaseDocument = ReleaseDocumentWireV1;

export function decodeReleaseDocumentWire(input: unknown): ReleaseDocumentWireV1 {
  return decodeCurrentRegistryWire(
    'release-document',
    ReleaseDocumentSchemaVersion,
    releaseDocumentWireSchemaV1,
    input,
  );
}

/** V1 is the first lineage version, so its pure migration is intentionally identity-only. */
export function migrateReleaseDocumentWireToCurrent(
  wire: ReleaseDocumentWireV1,
): ReleaseDocument {
  return releaseDocumentWireSchemaV1.parse(wire);
}

export function identifyReleaseDocument(
  input: unknown,
): Promise<RegistryCanonicalIdentity> {
  return identifyRegistryCanonicalJson(releaseDocumentWireSchemaV1, input);
}
