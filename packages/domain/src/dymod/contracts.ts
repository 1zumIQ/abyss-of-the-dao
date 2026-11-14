import semver from 'semver';
import { canonicalBase64UrlBytesSchema } from '@daoyuan/schema/base64';
import { z } from 'zod';
import {
  WORKSHOP_DLC_PACKAGE_NAME_PATTERN,
  WORKSHOP_MOD_PACKAGE_NAME_PATTERN,
  WORKSHOP_PUBLISHER_ID_PATTERN,
  WORKSHOP_RELEASE_ENTRY_ID_SOURCE,
  workshopPackageTypeOf,
} from '@daoyuan/content/workshop-identity';
import { openingPresetContentMapSchema } from '@daoyuan/domain/opening/contracts';
import {
  RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
} from '@daoyuan/domain/registry/snapshot-limits';

import { workshopPackageTagsSchema } from './package-tags';
import { workshopTavernArtifactIdentitySchemaV1 } from '@daoyuan/domain/tavern';
import {
  parseWorkshopDymodReleaseAssetPathname,
  workshopDymodReleaseAssetPathnameSchema,
  workshopDymodReleaseAssetPathnameSchemaV1,
  workshopDymodReleaseAssetPathnameSchemaV2,
} from '@daoyuan/content/workshop-identity/release-object-pathname';
import { workshopDymodDisplayLabelSchemaV1 } from './text-contracts';
import {
  workshopNormalizedTextSchema as normalizedTextSchema,
  workshopNormalizedLabelSchema as labelSchema,
} from './content-text';
import {
  byWorkshopEntryContentVersion,
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  normalizeWorkshopEntryOrdering,
  workshopEntryContentSchemaAt,
  workshopEntryKindsAt,
  workshopEntryOrderingKeysAt,
  workshopEntryOrderingShapeAt,
  workshopEntryReferenceUnion,
  workshopEntryUnion,
  type WorkshopEntryContentVersion,
  type WorkshopEntryKindAt,
} from '@daoyuan/domain/entry-content';
import {
  workshopEntryArchiveDirectory,
  workshopEntryDefaultEnabled,
  workshopEntryOrderingKey,
  type WorkshopEntryDefaultSource,
} from '@daoyuan/domain/entry-content/facts';
import {
  workshopDymodEntryIdSchemaV1,
  workshopDymodPackageDisplayNameSchemaV1,
  workshopDymodPackageIdSchemaV1,
  workshopDymodVersionSchemaV1,
} from './identity-contracts';

// Frozen `.dymod` bodies are the entry-content schemas of the version that
// introduced each kind; entries of every readable version use these kinds.
const workshopDymodRegexEntrySchemaV1 = workshopEntryContentSchemaAt(1, 'released', 'regex');
const workshopDymodScriptEntrySchemaV1 = workshopEntryContentSchemaAt(2, 'released', 'script');
const workshopDymodWorldbookEntrySchemaV1 = workshopEntryContentSchemaAt(1, 'released', 'worldbook').shape.worldbook;
const publishedWorldbookEntitySchemaV1 = workshopEntryContentSchemaAt(1, 'published', 'worldbook');
type WorkshopEntryKind = WorkshopEntryKindAt<WorkshopEntryContentVersion>;

export { workshopDymodDisplayLabelSchemaV1 } from './text-contracts';
export {
  workshopDymodRegexEntrySchemaV1,
  workshopDymodScriptEntrySchemaV1,
  workshopDymodWorldbookEntrySchemaV1,
};

export const workshopDymodAssetIdSchemaV1 = z.string().regex(
  /^asset_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,
);

export const WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_SCHEMA_VERSION = 1 as const;
export const WORKSHOP_DYMOD_SIGNATURE_CONTEXT =
  'daoyuan.workshop.dymod' as const;
export const WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION =
  'static-lossless-webp-v3' as const;
export const workshopDymodImageNormalizerVersionSchemaV1 = z.literal(
  WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION,
);

/**
 * Current archive hard bounds, the single owner of what every reader of a signed
 * `.dymod` admits. The shipped archive profile v1 froze 16 MiB / 1 MiB / 8 MiB /
 * 10 MiB; `build-profile.ts` keeps those literals, records these as profile v2
 * and names the profile writers enforce (`DYMOD_ARCHIVE_WRITER_PROFILE`). See the
 * capacity budgets in `docs/compose/spec/workshop-content-capacities.md`.
 */
export const WORKSHOP_DYMOD_LIMITS = Object.freeze({
  artifactBytes: 20 * 1024 * 1024,
  archiveEntries: 512,
  manifestBytes: 2 * 1024 * 1024,
  entryDocumentBytes: 8 * 1024 * 1024,
  readmeBytes: 2 * 1024 * 1024,
  cssBytes: 512 * 1024,
  payloadBytes: 16 * 1024 * 1024,
  totalUncompressedBytes: 18 * 1024 * 1024,
  pathBytes: 240,
  trustedPublicKeys: 32,
  releaseDocumentBytes: RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
  imageCount: 100,
  imageMaxEdge: 4_096,
  imageBytes: 8 * 1024 * 1024,
  releaseImageBytes: 100 * 1024 * 1024,
  imageBlurDataURLChars: 2_048,
} as const);

const displayLabelSchema = workshopDymodDisplayLabelSchemaV1;
const packageSummarySchema = labelSchema.max(120);
const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/u);
const assetIdSchema = workshopDymodAssetIdSchemaV1;
const blobIdSchema = z.string().regex(/^sha256:[0-9a-f]{64}$/u);
const keyIdSchema = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/u);
const signatureValueSchema = canonicalBase64UrlBytesSchema(64);
const comparatorOperatorPrefix = /^[<>=~^]+/u;
const semverRangeSchema = z.string().min(1).refine((value) => (
  semver.validRange(value) !== null
  && !value.split(/\s+|\|\|/u).some((token) => {
    const parsed = semver.parse(token.replace(comparatorOperatorPrefix, ''));
    return parsed !== null && parsed.prerelease.length > 0;
  })
));
const publisherIdSchema = z.string().regex(WORKSHOP_PUBLISHER_ID_PATTERN);

const dlcPackageSchema = z.strictObject({
  type: z.literal('dlc'),
  id: workshopDymodPackageIdSchemaV1.refine(
    (value) => workshopPackageTypeOf(value) === 'dlc',
  ),
  name: z.string().regex(WORKSHOP_DLC_PACKAGE_NAME_PATTERN),
  version: workshopDymodVersionSchemaV1,
  displayName: workshopDymodPackageDisplayNameSchemaV1,
});
const modPackageSchema = z.strictObject({
  type: z.literal('mod'),
  id: workshopDymodPackageIdSchemaV1.refine(
    (value) => workshopPackageTypeOf(value) === 'mod',
  ),
  name: z.string().regex(WORKSHOP_MOD_PACKAGE_NAME_PATTERN),
  version: workshopDymodVersionSchemaV1,
  displayName: workshopDymodPackageDisplayNameSchemaV1,
  publisherId: publisherIdSchema,
});
export const workshopDymodPackageIdentitySchemaV1 =
  z.discriminatedUnion('type', [dlcPackageSchema, modPackageSchema]);
const cardComponentIdSchema = normalizedTextSchema.regex(
  /^daoyuan\.[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*$/u,
);
const relationTargetIdSchema = z.union([
  cardComponentIdSchema,
  workshopDymodPackageIdSchemaV1,
]);
const relationMapSchema = z.record(relationTargetIdSchema, semverRangeSchema);

/** The published entity body that entry content owns. */
export const workshopDymodWorldbookEntitySchemaV1 = publishedWorldbookEntitySchemaV1;

/** @alias Character entries share the worldbook entity shape. */
export const workshopDymodCharacterEntrySchemaV1 =
  workshopDymodWorldbookEntitySchemaV1;

/** Archive path of one entry document, under its kind's signed archive directory. */
function entryPathSchema(kind: WorkshopEntryKind) {
  return z.string().regex(new RegExp(
    `^${workshopEntryArchiveDirectory(kind)}\\/${WORKSHOP_RELEASE_ENTRY_ID_SOURCE}\\.json$`,
    'u',
  ));
}

/** Entry document paths of shipped Manifest v1/v2 and PackageRelease v1-v3: entry-content 1. */
export const workshopDymodEntryDocumentPathSchemaV1 = z.union(workshopEntryKindsAt(1).map(entryPathSchema));
/** Entry document paths of one entry-content version, for Manifest v3 and PackageRelease v4. */
export function workshopDymodEntryDocumentPathSchemaAt(version: WorkshopEntryContentVersion) {
  return z.union(workshopEntryKindsAt(version).map(entryPathSchema));
}

const readmePathSchema = z.literal('README.md');
const stylePathSchema = z.string().regex(/^assets\/[a-z][a-z0-9_-]*\.css$/u);
/** Shipped Manifest v1/v2 archive paths; scripts first appear in Manifest v3. */
const archivePathSchema = z.union([
  ...workshopEntryKindsAt(1).map(entryPathSchema),
  readmePathSchema,
  stylePathSchema,
]);
function archivePathSchemaAt(version: WorkshopEntryContentVersion) {
  return z.union([...workshopEntryKindsAt(version).map(entryPathSchema), readmePathSchema, stylePathSchema]);
}
const manifestEntryMember = (kind: WorkshopEntryKind) => ({
  path: entryPathSchema(kind),
  defaultEnabled: z.boolean(),
});
/** Shipped Manifest v1/v2 entry index: entry-content 1, never scripts. */
export const workshopDymodManifestEntrySchemaV1 = workshopEntryReferenceUnion(1, manifestEntryMember);
const manifestFileSchema = z.strictObject({
  path: archivePathSchema,
  sha256: sha256Schema,
  byteLength: z.number().int().nonnegative().safe(),
});
const manifestAssetSchema = z.strictObject({
  label: displayLabelSchema,
  path: z.string().max(240).regex(
    /^assets\/(?:[a-z0-9][a-z0-9_-]{0,63}\/)*[a-z0-9][a-z0-9_-]{0,63}\.webp$/u,
  ),
  blobId: blobIdSchema,
});
const manifestBlobSchema = z.strictObject({
  blobId: blobIdSchema,
  url: z.url().startsWith('https://'),
  sha256: sha256Schema,
  mimeType: z.literal('image/webp'),
  width: z.number().int().positive().max(WORKSHOP_DYMOD_LIMITS.imageMaxEdge).safe(),
  height: z.number().int().positive().max(WORKSHOP_DYMOD_LIMITS.imageMaxEdge).safe(),
  byteLength: z.number().int().positive()
    .max(WORKSHOP_DYMOD_LIMITS.imageBytes).safe(),
});

export const workshopDymodManifestPayloadSchemaV1 = z.strictObject({
  package: workshopDymodPackageIdentitySchemaV1,
  dependencies: relationMapSchema
    .refine((value) => Object.keys(value).length > 0),
  conflicts: relationMapSchema,
  entries: z.record(workshopDymodEntryIdSchemaV1, workshopDymodManifestEntrySchemaV1)
    .refine((value) => Object.keys(value).length > 0),
  ordering: z.strictObject({
    worldbookOrder: z.array(workshopDymodEntryIdSchemaV1),
    regexOrder: z.array(workshopDymodEntryIdSchemaV1),
    styleOrder: z.array(z.string().regex(
      /^assets\/[a-z][a-z0-9_-]*\.css$/u,
    )),
  }),
  files: z.array(manifestFileSchema),
  assets: z.record(assetIdSchema, manifestAssetSchema)
    .refine(
      (assets) => Object.keys(assets).length <= WORKSHOP_DYMOD_LIMITS.imageCount,
    ),
  blobs: z.array(manifestBlobSchema)
    .max(WORKSHOP_DYMOD_LIMITS.imageCount),
}).superRefine(validateManifestRelations);

type ManifestRelations = { package: { id: string }; dependencies: Record<string, string>; conflicts: Record<string, string> };
function validateManifestRelations(payload: ManifestRelations, context: z.RefinementCtx): void {
  if (
    Object.hasOwn(payload.dependencies, payload.package.id)
    || Object.hasOwn(payload.conflicts, payload.package.id)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['dependencies'],
      message: 'A package cannot relate to itself',
    });
  }
  for (const target of Object.keys(payload.conflicts)) {
    if (Object.hasOwn(payload.dependencies, target)) {
      context.addIssue({
        code: 'custom',
        path: ['conflicts', target],
        message: 'A relation cannot be both dependency and conflict',
      });
    }
  }
}


export const workshopDymodManifestSchemaV1 = z.strictObject({
  schemaVersion: z.literal(1),
  payload: workshopDymodManifestPayloadSchemaV1,
  signature: z.strictObject({
    algorithm: z.literal('Ed25519'),
    keyId: keyIdSchema,
    value: signatureValueSchema,
  }),
});

export const workshopDymodProtectedSignatureSchemaV1 = z.strictObject({
  context: z.literal(WORKSHOP_DYMOD_SIGNATURE_CONTEXT),
  schemaVersion: z.literal(1),
  algorithm: z.literal('Ed25519'),
  keyId: keyIdSchema,
  payload: workshopDymodManifestPayloadSchemaV1,
});

const releaseWorldbookEntrySchema = z.strictObject({
  type: z.literal('worldbook'),
  defaultEnabled: z.boolean(),
  content: workshopDymodWorldbookEntitySchemaV1,
});
const releaseCharacterEntrySchema = z.strictObject({
  type: z.literal('character'),
  defaultEnabled: z.boolean(),
  content: workshopDymodCharacterEntrySchemaV1,
});
const releaseRegexEntrySchema = z.strictObject({
  type: z.literal('regex'),
  defaultEnabled: z.boolean(),
  content: workshopDymodRegexEntrySchemaV1,
});

/** The release-level default always restates the native switch in the signed body. */
function refineReleaseEntryDefault(
  entry: WorkshopEntryDefaultSource & Readonly<{ defaultEnabled: boolean }>,
  context: z.RefinementCtx,
): void {
  if (entry.defaultEnabled !== workshopEntryDefaultEnabled(entry)) {
    context.addIssue({
      code: 'custom',
      path: ['defaultEnabled'],
      message: 'Release entry default does not match content',
    });
  }
}

/**
 * Shipped ReleaseDocument v1/v2 entry union; it never contains scripts. The
 * Registry reads ReleaseDocuments with these same entry unions.
 */
export const workshopReleaseDocumentEntrySchemaV1 = z.discriminatedUnion('type', [
  releaseWorldbookEntrySchema,
  releaseCharacterEntrySchema,
  releaseRegexEntrySchema,
]).superRefine(refineReleaseEntryDefault);

/**
 * ReleaseDocument v3 entries of one entry-content version: published bodies
 * with their restated default switch. Both ReleaseDocument owners use them.
 */
export function workshopReleaseDocumentEntrySchemaAt(version: WorkshopEntryContentVersion) {
  return workshopEntryUnion(version, 'published', { defaultEnabled: z.boolean() })
    .superRefine(refineReleaseEntryDefault);
}

const releaseAssetShapeV1 = {
  label: labelSchema.max(256),
  path: z.string().max(240).regex(
    /^assets\/(?:[a-z0-9][a-z0-9_-]{0,63}\/)*[a-z0-9][a-z0-9_-]{0,63}\.webp$/u,
  ),
  pathname: workshopDymodReleaseAssetPathnameSchemaV1,
  normalizerVersion: workshopDymodImageNormalizerVersionSchemaV1,
  blurDataURL: z.string().max(WORKSHOP_DYMOD_LIMITS.imageBlurDataURLChars).regex(
    /^data:image\/webp;base64,(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u,
  ),
  blobId: blobIdSchema,
  sha256: sha256Schema,
  byteLength: z.number().int().positive()
    .max(WORKSHOP_DYMOD_LIMITS.imageBytes).safe(),
  mediaType: z.literal('image/webp'),
  width: z.number().int().positive().max(WORKSHOP_DYMOD_LIMITS.imageMaxEdge).safe(),
  height: z.number().int().positive().max(WORKSHOP_DYMOD_LIMITS.imageMaxEdge).safe(),
} as const;

/**
 * What a published image pathname names, or null when it is not one. The
 * pathname field reports a wrong layout itself, and refinements still run
 * after that issue, so they must never throw on such a value: a persisted
 * document is a union tried version by version.
 */
function releaseAssetPathnameIdentity(pathname: string) {
  return workshopDymodReleaseAssetPathnameSchema.safeParse(pathname).success
    ? parseWorkshopDymodReleaseAssetPathname(pathname)
    : null;
}

function refineReleaseAsset(
  asset: Readonly<{ blobId: string; sha256: string; pathname: string }>,
  context: z.RefinementCtx,
): void {
  if (asset.blobId !== `sha256:${asset.sha256}`) {
    context.addIssue({
      code: 'custom',
      path: ['blobId'],
      message: 'Release asset Blob ID must match its SHA-256',
    });
  }
  const identity = releaseAssetPathnameIdentity(asset.pathname);
  if (identity !== null && identity.sha256 !== asset.sha256) {
    context.addIssue({
      code: 'custom',
      path: ['pathname'],
      message: 'Release asset pathname must contain its SHA-256',
    });
  }
}

/** ReleaseDocument v1–v3 name each image by its release (V1 pathname). */
const releaseAssetSchema = z.strictObject(releaseAssetShapeV1).superRefine(refineReleaseAsset);

/** ReleaseDocument v4 names each image by its package-shared V2 pathname. */
const releaseAssetSchemaV4 = z.strictObject({
  ...releaseAssetShapeV1,
  pathname: workshopDymodReleaseAssetPathnameSchemaV2,
}).superRefine(refineReleaseAsset);

const workshopReleaseDocumentBaseSchemaV1 = z.strictObject({
  schemaVersion: z.literal(1),
  package: workshopDymodPackageIdentitySchemaV1,
  summary: packageSummarySchema,
  tags: workshopPackageTagsSchema,
  artifact: workshopTavernArtifactIdentitySchemaV1,
  dependencies: relationMapSchema,
  conflicts: relationMapSchema,
  entries: z.record(workshopDymodEntryIdSchemaV1, workshopReleaseDocumentEntrySchemaV1)
    .refine((entries) => Object.keys(entries).length > 0)
    .refine((entries) => Object.keys(entries).length <= 4_096),
  ordering: z.strictObject({
    worldbookOrder: z.array(workshopDymodEntryIdSchemaV1),
    regexOrder: z.array(workshopDymodEntryIdSchemaV1),
    styleOrder: z.array(z.string().regex(
      /^assets\/[a-z][a-z0-9_-]*\.css$/u,
    )),
  }),
  readme: normalizedTextSchema.nullable(),
  styles: z.record(
    z.string().regex(/^assets\/[a-z][a-z0-9_-]*\.css$/u),
    normalizedTextSchema,
  ),
  assets: z.record(assetIdSchema, releaseAssetSchema)
    .refine(
      (assets) => Object.keys(assets).length <= WORKSHOP_DYMOD_LIMITS.imageCount,
    ),
});

type ReleaseDocumentRefinementInput = Omit<z.infer<typeof workshopReleaseDocumentBaseSchemaV1>, 'schemaVersion' | 'entries' | 'ordering'> & {
  entries: Readonly<Record<string, Readonly<{ type: WorkshopEntryKind }>>>;
  openingPresets?: Record<string, unknown>;
  ordering: Readonly<{ styleOrder: readonly string[] } & Partial<Record<string, readonly string[]>>>;
};
/** Document invariants; entry orderings are those of the document's entry-content version. */
const validateReleaseDocumentRefinementInput = (
  version: WorkshopEntryContentVersion,
  imageKeys: 'release' | 'package' = 'release',
) => (
  document: ReleaseDocumentRefinementInput,
  context: z.RefinementCtx,
): void => {
  if (Object.keys(document.dependencies).length === 0 && Object.keys(document.entries).length > 0) {
    context.addIssue({
      code: 'custom',
      path: ['dependencies'],
      message: 'A release must declare a dependency path',
    });
  }
  if (
    Object.hasOwn(document.dependencies, document.package.id)
    || Object.hasOwn(document.conflicts, document.package.id)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['dependencies'],
      message: 'A package cannot relate to itself',
    });
  }
  for (const target of Object.keys(document.conflicts)) {
    if (Object.hasOwn(document.dependencies, target)) {
      context.addIssue({
        code: 'custom',
        path: ['conflicts', target],
        message: 'A relation cannot be both dependency and conflict',
      });
    }
  }
  for (const [assetId, asset] of imageKeys === 'release' ? Object.entries(document.assets) : []) {
    const pathname = releaseAssetPathnameIdentity(asset.pathname);
    if (pathname !== null && pathname.version !== document.package.version) {
      context.addIssue({
        code: 'custom',
        path: ['assets', assetId, 'pathname'],
        message: 'Release asset pathname version must match its package version',
      });
    }
  }
  const entryIds = new Map<string, string[]>();
  for (const [entryId, entry] of Object.entries(document.entries)) {
    const key = workshopEntryOrderingKey(entry.type);
    entryIds.set(key, [...entryIds.get(key) ?? [], entryId]);
  }
  for (const [path, actual, expected] of [
    ...workshopEntryOrderingKeysAt(version).map((key) => [key, document.ordering[key] ?? [], entryIds.get(key) ?? []] as const),
    ['styleOrder', document.ordering.styleOrder, Object.keys(document.styles)] as const,
  ]) {
    if (
      new Set(actual).size !== actual.length
      || actual.length !== expected.length
      || actual.some((value) => !expected.includes(value))
    ) {
      context.addIssue({
        code: 'custom',
        path: ['ordering', path],
        message: 'Release ordering is not an exact permutation',
      });
    }
  }
  const virtualPaths = Object.values(document.assets).map(({ path }) => path);
  const pathnames = Object.values(document.assets).map(({ pathname }) => pathname);
  if (
    new Set(virtualPaths).size !== virtualPaths.length
    || new Set(pathnames).size !== pathnames.length
  ) {
    context.addIssue({
      code: 'custom',
      path: ['assets'],
      message: 'Release asset paths must be unique',
    });
  }
};

export const workshopReleaseDocumentSchemaV1 = workshopReleaseDocumentBaseSchemaV1.superRefine(validateReleaseDocumentRefinementInput(1));

export const workshopDymodManifestPayloadSchemaV2 = z.strictObject({
  ...workshopDymodManifestPayloadSchemaV1.shape,
  dependencies: relationMapSchema,
  entries: z.record(workshopDymodEntryIdSchemaV1, workshopDymodManifestEntrySchemaV1),
  openingPresets: openingPresetContentMapSchema,
  ordering: workshopDymodManifestPayloadSchemaV1.shape.ordering.extend({ openingPresetOrder: z.array(workshopDymodEntryIdSchemaV1) }),
}).superRefine(validateManifestRelations).superRefine(validateOpeningContent);

function validateOpeningContent(value: { entries: Record<string, unknown>; dependencies: Record<string, string>; openingPresets: Record<string, unknown>; ordering: { openingPresetOrder: string[] } }, context: z.RefinementCtx): void {
  const presets = Object.keys(value.openingPresets);
  const entries = Object.keys(value.entries);
  if (entries.length + presets.length === 0) context.addIssue({ code: 'custom', path: ['openingPresets'], message: 'A package must contain runtime content or an opening preset' });
  if (entries.length > 0 && Object.keys(value.dependencies).length === 0) context.addIssue({ code: 'custom', path: ['dependencies'], message: 'Runtime content must declare a dependency path' });
  const order = value.ordering.openingPresetOrder;
  if (order.length !== presets.length || new Set(order).size !== order.length || order.some((id) => !Object.hasOwn(value.openingPresets, id))) context.addIssue({ code: 'custom', path: ['ordering', 'openingPresetOrder'], message: 'Opening preset ordering must be an exact permutation' });
}
export const workshopDymodManifestSchemaV2 = z.strictObject({ schemaVersion: z.literal(2), payload: workshopDymodManifestPayloadSchemaV2, signature: workshopDymodManifestSchemaV1.shape.signature });

/**
 * Manifest v3 fields at one entry-content version: the signed tag, entry
 * index, archive documents and entry orderings all come from that version.
 */
function manifestPayloadShapeAt<V extends WorkshopEntryContentVersion>(version: V) {
  return {
    ...workshopDymodManifestPayloadSchemaV2.shape,
    contentVersion: z.literal(version),
    entries: z.record(workshopDymodEntryIdSchemaV1, workshopEntryReferenceUnion(version, manifestEntryMember)),
    files: z.array(manifestFileSchema.extend({ path: archivePathSchemaAt(version) })),
    // Typed over every version, so the refinements accept each member.
    ordering: z.strictObject({
      ...workshopEntryOrderingShapeAt<WorkshopEntryContentVersion>(version),
      styleOrder: workshopDymodManifestPayloadSchemaV2.shape.ordering.shape.styleOrder,
      openingPresetOrder: workshopDymodManifestPayloadSchemaV2.shape.ordering.shape.openingPresetOrder,
    }),
  };
}

/** Manifest v3 tags the entry-content version of its entries. */
function manifestPayloadSchemaAt<V extends WorkshopEntryContentVersion>(version: V) {
  return z.strictObject(manifestPayloadShapeAt(version))
    .superRefine(validateManifestRelations)
    .superRefine(validateOpeningContent);
}
function manifestPayloadSourceSchemaAt<V extends WorkshopEntryContentVersion>(version: V) {
  const { files: ignoredFiles, ...shape } = manifestPayloadShapeAt(version);
  void ignoredFiles;
  return z.strictObject(shape);
}
export const workshopDymodManifestPayloadSchemaV3 = byWorkshopEntryContentVersion(manifestPayloadSchemaAt);
/** The unsigned v3 payload a compiler emits, before archive files exist. */
export const workshopDymodManifestPayloadSourceSchemaV3 = byWorkshopEntryContentVersion(manifestPayloadSourceSchemaAt);
export const workshopDymodManifestSchemaV3 = z.strictObject({ schemaVersion: z.literal(3), payload: workshopDymodManifestPayloadSchemaV3, signature: workshopDymodManifestSchemaV1.shape.signature });
/**
 * Manifest v4 keeps the v3 payload. Its version states where the published
 * images are: every Blob URL names a package-shared V2 pathname, where v1–v3
 * name a release-scoped V1 pathname. Archive closure enforces each.
 */
export const workshopDymodManifestPayloadSchemaV4 = byWorkshopEntryContentVersion(manifestPayloadSchemaAt);
/** The unsigned v4 payload a compiler emits, before archive files exist. */
export const workshopDymodManifestPayloadSourceSchemaV4 = byWorkshopEntryContentVersion(manifestPayloadSourceSchemaAt);
export const workshopDymodManifestSchemaV4 = z.strictObject({ schemaVersion: z.literal(4), payload: workshopDymodManifestPayloadSchemaV4, signature: workshopDymodManifestSchemaV1.shape.signature });
export const workshopDymodManifestWireSchema = z.union([workshopDymodManifestSchemaV1, workshopDymodManifestSchemaV2, workshopDymodManifestSchemaV3, workshopDymodManifestSchemaV4]);
export const workshopDymodProtectedSignatureSchemaV2 = z.strictObject({ ...workshopDymodProtectedSignatureSchemaV1.shape, schemaVersion: z.literal(2), payload: workshopDymodManifestPayloadSchemaV2 });
export const workshopDymodProtectedSignatureSchemaV3 = z.strictObject({ ...workshopDymodProtectedSignatureSchemaV1.shape, schemaVersion: z.literal(3), payload: workshopDymodManifestPayloadSchemaV3 });
export const workshopDymodProtectedSignatureSchemaV4 = z.strictObject({ ...workshopDymodProtectedSignatureSchemaV1.shape, schemaVersion: z.literal(4), payload: workshopDymodManifestPayloadSchemaV4 });
export const workshopReleaseDocumentSchemaV2 = z.strictObject({
  ...workshopReleaseDocumentBaseSchemaV1.shape,
  schemaVersion: z.literal(2),
  entries: z.record(workshopDymodEntryIdSchemaV1, workshopReleaseDocumentEntrySchemaV1).refine((entries) => Object.keys(entries).length <= 4_096),
  openingPresets: openingPresetContentMapSchema,
  ordering: workshopReleaseDocumentBaseSchemaV1.shape.ordering.extend({ openingPresetOrder: z.array(workshopDymodEntryIdSchemaV1) }),
}).superRefine(validateReleaseDocumentRefinementInput(1)).superRefine(validateOpeningContent);

/**
 * ReleaseDocument v3 and v4 at one entry-content version, beside Manifest v3
 * and v4: the signed tag decides its entry kinds and orderings, and the
 * version decides where its images are (v3 release-keyed, v4 package-keyed).
 */
function workshopReleaseDocumentSchemaAt<V extends WorkshopEntryContentVersion, S extends 3 | 4>(version: V, schemaVersion: S) {
  return z.strictObject({
    ...workshopReleaseDocumentSchemaV2.shape,
    schemaVersion: z.literal(schemaVersion),
    contentVersion: z.literal(version),
    entries: z.record(workshopDymodEntryIdSchemaV1, workshopReleaseDocumentEntrySchemaAt(version))
      .refine((entries) => Object.keys(entries).length <= 4_096),
    // Typed over every version, so the refinements accept each member.
    ordering: z.strictObject({
      ...workshopEntryOrderingShapeAt<WorkshopEntryContentVersion>(version),
      styleOrder: workshopReleaseDocumentSchemaV2.shape.ordering.shape.styleOrder,
      openingPresetOrder: workshopReleaseDocumentSchemaV2.shape.ordering.shape.openingPresetOrder,
    }),
    assets: z.record(assetIdSchema, schemaVersion === 4 ? releaseAssetSchemaV4 : releaseAssetSchema)
      .refine(
        (assets) => Object.keys(assets).length <= WORKSHOP_DYMOD_LIMITS.imageCount,
      ),
  }).superRefine(validateReleaseDocumentRefinementInput(version, schemaVersion === 4 ? 'package' : 'release')).superRefine(validateOpeningContent);
}
export const workshopReleaseDocumentSchemaV3 = byWorkshopEntryContentVersion((version) => workshopReleaseDocumentSchemaAt(version, 3));
export const workshopReleaseDocumentSchemaV4 = byWorkshopEntryContentVersion((version) => workshopReleaseDocumentSchemaAt(version, 4));
export const workshopReleaseDocumentPersistedSchema = z.union([workshopReleaseDocumentSchemaV1, workshopReleaseDocumentSchemaV2, workshopReleaseDocumentSchemaV3, workshopReleaseDocumentSchemaV4]);
export type WorkshopDymodManifestWire = z.infer<typeof workshopDymodManifestWireSchema>;
const workshopReleaseDocumentCurrentSchema = workshopReleaseDocumentSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, 4);
/**
 * A verified ReleaseDocument read as current: every entry ordering present,
 * and the signed entry-content tag kept (shipped v1/v2 are entry-content 1).
 * `schemaVersion` keeps where its images are: 3 for the release-keyed
 * documents (v1–v3), 4 for the package-keyed ones.
 */
export type WorkshopReleaseDocument = Omit<z.infer<typeof workshopReleaseDocumentCurrentSchema>, 'contentVersion' | 'schemaVersion'>
  & Readonly<{ schemaVersion: 3 | 4; contentVersion: WorkshopEntryContentVersion }>;
/** Call only after the raw ReleaseDocument bytes and their hash were verified. */
export function normalizeWorkshopReleaseDocument(document: z.infer<typeof workshopReleaseDocumentPersistedSchema>): WorkshopReleaseDocument {
  if (document.schemaVersion === 3 || document.schemaVersion === 4) {
    return { ...document, ordering: normalizeWorkshopEntryOrdering(document.ordering) } as WorkshopReleaseDocument;
  }
  const ordering = normalizeWorkshopEntryOrdering({ ...document.ordering, openingPresetOrder: document.schemaVersion === 2 ? document.ordering.openingPresetOrder : [] });
  return {
    ...document,
    schemaVersion: 3,
    contentVersion: 1,
    openingPresets: document.schemaVersion === 2 ? document.openingPresets : {},
    ordering,
  };
}


const rawPublicKeySchema = canonicalBase64UrlBytesSchema(32);
export const workshopDymodPublicKeyRegistryEnvelopeSchemaV1 = z.strictObject({
  schemaVersion: z.literal(
    WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_SCHEMA_VERSION,
  ),
  data: z.strictObject({
    trustDomain: z.enum(['production', 'preview']),
    keys: z.record(keyIdSchema, z.strictObject({
      algorithm: z.literal('Ed25519'),
      format: z.literal('raw'),
      encoding: z.literal('base64url'),
      value: rawPublicKeySchema,
    })).refine((keys) => Object.keys(keys).length > 0)
      .refine(
        (keys) => (
          Object.keys(keys).length <= WORKSHOP_DYMOD_LIMITS.trustedPublicKeys
        ),
      )
      .refine(
        (keys) => new Set(
          Object.values(keys).map(({ value }) => value),
        ).size === Object.keys(keys).length,
      ),
  }),
});

export type WorkshopDymodWorldbookEntryV1 = z.infer<
  typeof workshopDymodWorldbookEntrySchemaV1
>;
export type WorkshopDymodWorldbookEntityV1 = z.infer<
  typeof workshopDymodWorldbookEntitySchemaV1
>;
export type WorkshopDymodRegexEntryV1 = z.infer<
  typeof workshopDymodRegexEntrySchemaV1
>;
export type WorkshopDymodScriptEntryV1 = z.infer<
  typeof workshopDymodScriptEntrySchemaV1
>;
export type WorkshopDymodPublicKeyRegistryEnvelopeV1 = z.infer<
  typeof workshopDymodPublicKeyRegistryEnvelopeSchemaV1
>;

/** The signed entry document of a kind: its current published body. */
export function workshopDymodEntrySchema(
  type: WorkshopEntryKind,
): z.ZodType<unknown> {
  return workshopEntryContentSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, 'published', type);
}
