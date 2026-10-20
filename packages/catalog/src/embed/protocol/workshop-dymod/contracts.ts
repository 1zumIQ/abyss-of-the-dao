import { wellFormedUnicodeTextSchema } from '@daoyuan/schema/text';
import semver from 'semver';
import { z } from 'zod';
import { openingPresetContentMapSchema } from '@daoyuan/catalog/opening/contracts';

import { imageSchemaV2 } from '@daoyuan/catalog/images';
import { workshopPackageTagsSchema } from '../workshop-package-tags';
import { workshopTavernArtifactIdentitySchemaV1 } from '../workshop-tavern/contracts';
import {
  parseWorkshopDymodReleaseAssetPathnameV1,
  workshopDymodReleaseAssetPathnameSchemaV1,
} from './release-asset-pathname';
import { workshopDymodDisplayLabelSchemaV1 } from './text-contracts';
import {
  regexEntrySchemaV1 as workshopDymodRegexEntrySchemaV1,
  worldbookEntrySchemaV1 as workshopDymodWorldbookEntrySchemaV1,
} from './content-schemas';
import {
  workshopDymodEntityDisplayNameSchemaV1,
  workshopDymodEntryIdSchemaV1,
  workshopDymodPackageDisplayNameSchemaV1,
  workshopDymodPackageIdSchemaV1,
  workshopDymodVersionSchemaV1,
} from './identity-contracts';

export { workshopDymodDisplayLabelSchemaV1 } from './text-contracts';
export { workshopDymodRegexEntrySchemaV1, workshopDymodWorldbookEntrySchemaV1 };

export const workshopDymodAssetIdSchemaV1 = z.string().regex(
  /^asset_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,
);

export const WORKSHOP_DYMOD_SCHEMA_VERSION = 2 as const;
export const WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_SCHEMA_VERSION = 1 as const;
export const WORKSHOP_DYMOD_SIGNATURE_CONTEXT =
  'daoyuan.workshop.dymod' as const;
export const WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION =
  'static-lossless-webp-v3' as const;
export const workshopDymodImageNormalizerVersionSchemaV1 = z.literal(
  WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION,
);

export const WORKSHOP_DYMOD_LIMITS = Object.freeze({
  artifactBytes: 16 * 1024 * 1024,
  archiveEntries: 512,
  manifestBytes: 2 * 1024 * 1024,
  entryDocumentBytes: 1024 * 1024,
  readmeBytes: 2 * 1024 * 1024,
  cssBytes: 512 * 1024,
  payloadBytes: 8 * 1024 * 1024,
  totalUncompressedBytes: 10 * 1024 * 1024,
  pathBytes: 240,
  trustedPublicKeys: 32,
  releaseDocumentBytes: 12 * 1024 * 1024,
  imageCount: 100,
  imageMaxEdge: 4_096,
  imageBytes: 8 * 1024 * 1024,
  releaseImageBytes: 100 * 1024 * 1024,
  imageBlurDataURLChars: 2_048,
} as const);

const normalizedTextSchema = wellFormedUnicodeTextSchema
  .refine((value) => value.normalize('NFC') === value)
  .refine((value) => !value.includes('\r'));
const labelSchema = normalizedTextSchema
  .min(1)
  .refine((value) => value === value.trim());
const displayLabelSchema = workshopDymodDisplayLabelSchemaV1;
const packageSummarySchema = labelSchema.max(120);
const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/u);
const assetIdSchema = workshopDymodAssetIdSchemaV1;
const blobIdSchema = z.string().regex(/^sha256:[0-9a-f]{64}$/u);
const keyIdSchema = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/u);
const signatureValueSchema = z.string().regex(/^[A-Za-z0-9_-]{85}[AQgw]$/u);
const comparatorOperatorPrefix = /^[<>=~^]+/u;
const semverRangeSchema = z.string().min(1).refine((value) => (
  semver.validRange(value) !== null
  && !value.split(/\s+|\|\|/u).some((token) => {
    const parsed = semver.parse(token.replace(comparatorOperatorPrefix, ''));
    return parsed !== null && parsed.prerelease.length > 0;
  })
));
const publisherIdSchema = z.string().regex(
  /^pub_v[1-9]\d*_[0-9a-f]{32}$/u,
);

const dlcPackageSchema = z.strictObject({
  type: z.literal('dlc'),
  id: workshopDymodPackageIdSchemaV1.refine(
    (value) => value.startsWith('dlc:'),
  ),
  name: z.string().regex(/^daoyuan\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/u),
  version: workshopDymodVersionSchemaV1,
  displayName: workshopDymodPackageDisplayNameSchemaV1,
});
const modPackageSchema = z.strictObject({
  type: z.literal('mod'),
  id: workshopDymodPackageIdSchemaV1.refine(
    (value) => value.startsWith('mod:'),
  ),
  name: z.string().regex(
    /^pub_v[1-9]\d*_[0-9a-f]{32}\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/u,
  ),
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

export const workshopDymodWorldbookEntitySchemaV1 = z.strictObject({
  displayName: workshopDymodEntityDisplayNameSchemaV1,
  worldbook: workshopDymodWorldbookEntrySchemaV1,
  images: z.array(imageSchemaV2),
});

export const workshopDymodCharacterEntrySchemaV1 =
  workshopDymodWorldbookEntitySchemaV1;

const entryPathByType = Object.freeze({
  worldbook: z.string().regex(
    /^worldbooks\/entry_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.json$/u,
  ),
  character: z.string().regex(
    /^characters\/entry_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.json$/u,
  ),
  regex: z.string().regex(
    /^regex\/entry_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.json$/u,
  ),
});
const archivePathSchema = z.union([
  entryPathByType.worldbook,
  entryPathByType.character,
  entryPathByType.regex,
  z.literal('README.md'),
  z.string().regex(/^assets\/[a-z][a-z0-9_-]*\.css$/u),
]);
const manifestEntrySchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('worldbook'),
    path: entryPathByType.worldbook,
    defaultEnabled: z.boolean(),
  }),
  z.strictObject({
    type: z.literal('character'),
    path: entryPathByType.character,
    defaultEnabled: z.boolean(),
  }),
  z.strictObject({
    type: z.literal('regex'),
    path: entryPathByType.regex,
    defaultEnabled: z.boolean(),
  }),
]);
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
  entries: z.record(workshopDymodEntryIdSchemaV1, manifestEntrySchema)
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

const releaseEntrySchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('worldbook'),
    defaultEnabled: z.boolean(),
    content: workshopDymodWorldbookEntitySchemaV1,
  }),
  z.strictObject({
    type: z.literal('character'),
    defaultEnabled: z.boolean(),
    content: workshopDymodCharacterEntrySchemaV1,
  }),
  z.strictObject({
    type: z.literal('regex'),
    defaultEnabled: z.boolean(),
    content: workshopDymodRegexEntrySchemaV1,
  }),
]).superRefine((entry, context) => {
  const enabled = entry.type === 'regex'
    ? !entry.content.disabled
    : entry.content.worldbook.enabled;
  if (entry.defaultEnabled !== enabled) {
    context.addIssue({
      code: 'custom',
      path: ['defaultEnabled'],
      message: 'Release entry default does not match content',
    });
  }
});

const releaseAssetSchema = z.strictObject({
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
}).superRefine((asset, context) => {
  if (asset.blobId !== `sha256:${asset.sha256}`) {
    context.addIssue({
      code: 'custom',
      path: ['blobId'],
      message: 'Release asset Blob ID must match its SHA-256',
    });
  }
  if (parseWorkshopDymodReleaseAssetPathnameV1(asset.pathname).sha256 !== asset.sha256) {
    context.addIssue({
      code: 'custom',
      path: ['pathname'],
      message: 'Release asset pathname must contain its SHA-256',
    });
  }
});

const workshopReleaseDocumentBaseSchemaV1 = z.strictObject({
  schemaVersion: z.literal(1),
  package: workshopDymodPackageIdentitySchemaV1,
  summary: packageSummarySchema,
  tags: workshopPackageTagsSchema,
  artifact: workshopTavernArtifactIdentitySchemaV1,
  dependencies: relationMapSchema,
  conflicts: relationMapSchema,
  entries: z.record(workshopDymodEntryIdSchemaV1, releaseEntrySchema)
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

type ReleaseDocumentRefinementInput = Omit<z.infer<typeof workshopReleaseDocumentBaseSchemaV1>, 'schemaVersion'> & { openingPresets?: Record<string, unknown>; ordering: z.infer<typeof workshopReleaseDocumentBaseSchemaV1>['ordering'] & { openingPresetOrder?: string[] } };
function validateReleaseDocumentRefinementInput(document: ReleaseDocumentRefinementInput, context: z.RefinementCtx): void {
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
  for (const [assetId, asset] of Object.entries(document.assets)) {
    const pathname = parseWorkshopDymodReleaseAssetPathnameV1(asset.pathname);
    if (pathname.version !== document.package.version) {
      context.addIssue({
        code: 'custom',
        path: ['assets', assetId, 'pathname'],
        message: 'Release asset pathname version must match its package version',
      });
    }
  }
  const worldbookIds: string[] = [];
  const regexIds: string[] = [];
  for (const [entryId, entry] of Object.entries(document.entries)) {
    (entry.type === 'regex' ? regexIds : worldbookIds).push(entryId);
  }
  for (const [path, actual, expected] of [
    ['worldbookOrder', document.ordering.worldbookOrder, worldbookIds],
    ['regexOrder', document.ordering.regexOrder, regexIds],
    ['styleOrder', document.ordering.styleOrder, Object.keys(document.styles)],
  ] as const) {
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
}

export const workshopReleaseDocumentSchemaV1 = workshopReleaseDocumentBaseSchemaV1.superRefine(validateReleaseDocumentRefinementInput);

export const workshopDymodManifestPayloadSchemaV2 = z.strictObject({
  ...workshopDymodManifestPayloadSchemaV1.shape,
  dependencies: relationMapSchema,
  entries: z.record(workshopDymodEntryIdSchemaV1, manifestEntrySchema),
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
export const workshopDymodManifestWireSchema = z.union([workshopDymodManifestSchemaV1, workshopDymodManifestSchemaV2]);
export const workshopDymodProtectedSignatureSchemaV2 = z.strictObject({ ...workshopDymodProtectedSignatureSchemaV1.shape, schemaVersion: z.literal(2), payload: workshopDymodManifestPayloadSchemaV2 });
export const workshopReleaseDocumentSchemaV2 = z.strictObject({
  ...workshopReleaseDocumentBaseSchemaV1.shape,
  schemaVersion: z.literal(2),
  entries: z.record(workshopDymodEntryIdSchemaV1, releaseEntrySchema).refine((entries) => Object.keys(entries).length <= 4_096),
  openingPresets: openingPresetContentMapSchema,
  ordering: workshopReleaseDocumentBaseSchemaV1.shape.ordering.extend({ openingPresetOrder: z.array(workshopDymodEntryIdSchemaV1) }),
}).superRefine(validateReleaseDocumentRefinementInput).superRefine(validateOpeningContent);
export const workshopReleaseDocumentPersistedSchema = z.union([workshopReleaseDocumentSchemaV1, workshopReleaseDocumentSchemaV2]);
export type WorkshopDymodManifestV2 = z.infer<typeof workshopDymodManifestSchemaV2>;
export type WorkshopDymodManifestWire = z.infer<typeof workshopDymodManifestWireSchema>;
export type WorkshopReleaseDocumentV2 = z.infer<typeof workshopReleaseDocumentSchemaV2>;
export function normalizeWorkshopReleaseDocument(document: z.infer<typeof workshopReleaseDocumentPersistedSchema>): WorkshopReleaseDocumentV2 {
  return document.schemaVersion === 2 ? document : { ...document, schemaVersion: 2, openingPresets: {}, ordering: { ...document.ordering, openingPresetOrder: [] } };
}


const rawPublicKeySchema = z.string().regex(
  /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/u,
);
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

export type WorkshopDymodManifestV1 = z.infer<
  typeof workshopDymodManifestSchemaV1
>;
export type WorkshopDymodWorldbookEntryV1 = z.infer<
  typeof workshopDymodWorldbookEntrySchemaV1
>;
export type WorkshopDymodWorldbookEntityV1 = z.infer<
  typeof workshopDymodWorldbookEntitySchemaV1
>;
export type WorkshopDymodRegexEntryV1 = z.infer<
  typeof workshopDymodRegexEntrySchemaV1
>;
export type WorkshopReleaseDocumentV1 = z.infer<
  typeof workshopReleaseDocumentSchemaV1
>;
export type WorkshopReleaseDocument = WorkshopReleaseDocumentV2;
export type WorkshopDymodPublicKeyRegistryEnvelopeV1 = z.infer<
  typeof workshopDymodPublicKeyRegistryEnvelopeSchemaV1
>;

export function workshopDymodEntryByteLimit(path: string): number | null {
  if (path === 'manifest.json') return WORKSHOP_DYMOD_LIMITS.manifestBytes;
  if (path === 'README.md') return WORKSHOP_DYMOD_LIMITS.readmeBytes;
  if (/^assets\/[a-z][a-z0-9_-]*\.css$/u.test(path)) {
    return WORKSHOP_DYMOD_LIMITS.cssBytes;
  }
  if (
    entryPathByType.worldbook.safeParse(path).success
    || entryPathByType.character.safeParse(path).success
    || entryPathByType.regex.safeParse(path).success
  ) {
    return WORKSHOP_DYMOD_LIMITS.entryDocumentBytes;
  }
  return null;
}

export function workshopDymodEntrySchema(
  type: 'worldbook' | 'character' | 'regex',
): z.ZodType<unknown> {
  if (type === 'worldbook') return workshopDymodWorldbookEntitySchemaV1;
  if (type === 'character') return workshopDymodCharacterEntrySchemaV1;
  return workshopDymodRegexEntrySchemaV1;
}
