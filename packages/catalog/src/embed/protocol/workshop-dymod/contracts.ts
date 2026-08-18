import { wellFormedUnicodeTextSchema } from '@daoyuan/schema/text';
import semver from 'semver';
import { z } from 'zod';

import { workshopTavernArtifactIdentitySchemaV1 } from '../workshop-tavern';
import { workshopDymodAssetIdSchemaV1 } from './identifiers';
import { workshopDymodDisplayLabelSchemaV1 } from './text-contracts';

export { workshopDymodDisplayLabelSchemaV1 } from './text-contracts';
export { workshopDymodAssetIdSchemaV1 } from './identifiers';

export const WORKSHOP_DYMOD_SCHEMA_VERSION = 1 as const;
export const WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_SCHEMA_VERSION = 1 as const;
export const WORKSHOP_DYMOD_SIGNATURE_CONTEXT =
  'daoyuan.workshop.dymod' as const;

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
  imageBytes: 8 * 1024 * 1024,
  releaseImageBytes: 100 * 1024 * 1024,
} as const);

const normalizedTextSchema = wellFormedUnicodeTextSchema
  .refine((value) => value.normalize('NFC') === value)
  .refine((value) => !value.includes('\r'));
const labelSchema = normalizedTextSchema
  .min(1)
  .refine((value) => value === value.trim());
const displayTextSchema = normalizedTextSchema.max(256);
const displayLabelSchema = workshopDymodDisplayLabelSchemaV1;
const packageTitleSchema = labelSchema.max(120);
const packageSummarySchema = labelSchema.max(120);
const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/u);
const lowercaseUuidV4Schema = z.uuidv4().refine(
  (value) => value === value.toLowerCase(),
);
const entryIdSchema = z.string().regex(
  /^entry_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,
);
const assetIdSchema = workshopDymodAssetIdSchemaV1;
const variantIdSchema = z.string().regex(
  /^variant_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,
);
const blobIdSchema = z.string().regex(/^sha256:[0-9a-f]{64}$/u);
const keyIdSchema = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/u);
const signatureValueSchema = z.string().regex(/^[A-Za-z0-9_-]{85}[AQgw]$/u);
const versionSchema = z.string()
  .regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u)
  .refine((value) => semver.valid(value) === value);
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
  id: z.string().regex(
    /^dlc:daoyuan\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/u,
  ),
  name: z.string().regex(/^daoyuan\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/u),
  version: versionSchema,
  displayName: packageTitleSchema,
});
const modPackageSchema = z.strictObject({
  type: z.literal('mod'),
  id: z.string().regex(
    /^mod:pub_v[1-9]\d*_[0-9a-f]{32}\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/u,
  ),
  name: z.string().regex(
    /^pub_v[1-9]\d*_[0-9a-f]{32}\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/u,
  ),
  version: versionSchema,
  displayName: packageTitleSchema,
  publisherId: publisherIdSchema,
});
export const workshopDymodPackageIdentitySchemaV1 =
  z.discriminatedUnion('type', [dlcPackageSchema, modPackageSchema]);
const cardComponentIdSchema = normalizedTextSchema.regex(
  /^daoyuan\.[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*$/u,
);
const packageIdSchema = z.union([
  dlcPackageSchema.shape.id,
  modPackageSchema.shape.id,
]);
const relationTargetIdSchema = z.union([
  cardComponentIdSchema,
  packageIdSchema,
]);
const relationMapSchema = z.record(relationTargetIdSchema, semverRangeSchema);

const timedEffectSchema = z.number()
  .int()
  .min(0)
  .max(999_999)
  .nullable();
const worldbookExtensionsSchema = z.strictObject({
  position: z.number().int().min(0).max(7),
  exclude_recursion: z.boolean(),
  display_index: z.number().int().nonnegative(),
  probability: z.number().int().min(0).max(100),
  useProbability: z.boolean(),
  depth: z.number().int().min(0).max(9_999),
  selectiveLogic: z.number().int().min(0).max(3),
  outlet_name: displayTextSchema,
  group: displayTextSchema,
  group_override: z.boolean(),
  group_weight: z.number().int().min(1).max(999_999),
  prevent_recursion: z.boolean(),
  delay_until_recursion: z.union([
    z.boolean(),
    z.number().int().min(2),
  ]),
  scan_depth: z.number().int().min(0).max(1_000).nullable(),
  match_whole_words: z.boolean().nullable(),
  use_group_scoring: z.boolean(),
  case_sensitive: z.boolean().nullable(),
  automation_id: displayTextSchema,
  role: z.number().int().min(0).max(2),
  vectorized: z.boolean(),
  sticky: timedEffectSchema,
  cooldown: timedEffectSchema,
  delay: timedEffectSchema,
  match_persona_description: z.boolean(),
  match_character_description: z.boolean(),
  match_character_personality: z.boolean(),
  match_character_depth_prompt: z.boolean(),
  match_scenario: z.boolean(),
  match_creator_notes: z.boolean(),
  triggers: z.array(z.enum([
    'normal',
    'continue',
    'impersonate',
    'swipe',
    'regenerate',
    'quiet',
  ])).refine((values) => new Set(values).size === values.length),
  ignore_budget: z.boolean(),
});

export const workshopDymodWorldbookEntrySchemaV1 = z.strictObject({
  id: z.number().int().nonnegative(),
  keys: z.array(normalizedTextSchema),
  secondary_keys: z.array(normalizedTextSchema),
  comment: displayTextSchema,
  content: normalizedTextSchema,
  constant: z.boolean(),
  selective: z.boolean(),
  insertion_order: z.number().int().min(0).max(9_999),
  enabled: z.boolean(),
  position: z.enum(['before_char', 'after_char']),
  use_regex: z.literal(true),
  extensions: worldbookExtensionsSchema,
}).superRefine(({ position, extensions }, context) => {
  const expected = extensions.position === 0 ? 'before_char' : 'after_char';
  if (position !== expected) {
    context.addIssue({
      code: 'custom',
      path: ['position'],
      message: 'Worldbook position projection is inconsistent',
    });
  }
});

const regexPlacementSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(5),
  z.literal(6),
]);
export const workshopDymodRegexEntrySchemaV1 = z.strictObject({
  id: lowercaseUuidV4Schema,
  scriptName: displayLabelSchema,
  disabled: z.boolean(),
  runOnEdit: z.boolean(),
  findRegex: normalizedTextSchema.min(1),
  trimStrings: z.array(normalizedTextSchema),
  replaceString: normalizedTextSchema,
  placement: z.array(regexPlacementSchema).superRefine((values, context) => {
    if (new Set(values).size !== values.length) {
      context.addIssue({ code: 'custom', message: 'Duplicate Regex placement' });
    }
    if (values.some((value, index) => (
      index > 0 && values[index - 1]! >= value
    ))) {
      context.addIssue({ code: 'custom', message: 'Regex placement is not sorted' });
    }
  }),
  substituteRegex: z.number().int().min(0).max(2),
  minDepth: z.number().int().min(-1).max(9_999).nullable(),
  maxDepth: z.number().int().min(0).max(9_999).nullable(),
  markdownOnly: z.boolean(),
  promptOnly: z.boolean(),
}).superRefine(({ minDepth, maxDepth }, context) => {
  if (minDepth !== null && maxDepth !== null && maxDepth <= minDepth) {
    context.addIssue({
      code: 'custom',
      path: ['maxDepth'],
      message: 'Regex maxDepth must be greater than minDepth',
    });
  }
});

const portraitVariantSchema = z.strictObject({
  id: variantIdSchema,
  label: displayLabelSchema,
  image: assetIdSchema,
});
export const workshopDymodCharacterEntrySchemaV1 = z.strictObject({
  displayName: displayLabelSchema,
  worldbook: workshopDymodWorldbookEntrySchemaV1,
  portrait: assetIdSchema.optional(),
  portraitVariants: z.array(portraitVariantSchema).refine(
    (values) => new Set(values.map(({ id }) => id)).size === values.length,
  ),
});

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
  width: z.number().int().positive().max(4_096).safe(),
  height: z.number().int().positive().max(4_096).safe(),
  byteLength: z.number().int().positive()
    .max(WORKSHOP_DYMOD_LIMITS.imageBytes).safe(),
});

export const workshopDymodManifestPayloadSchemaV1 = z.strictObject({
  package: workshopDymodPackageIdentitySchemaV1,
  dependencies: relationMapSchema
    .refine((value) => Object.keys(value).length > 0),
  conflicts: relationMapSchema,
  entries: z.record(entryIdSchema, manifestEntrySchema)
    .refine((value) => Object.keys(value).length > 0),
  ordering: z.strictObject({
    worldbookOrder: z.array(entryIdSchema),
    regexOrder: z.array(entryIdSchema),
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
}).superRefine((payload, context) => {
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
});

export const workshopDymodManifestSchemaV1 = z.strictObject({
  schemaVersion: z.literal(WORKSHOP_DYMOD_SCHEMA_VERSION),
  payload: workshopDymodManifestPayloadSchemaV1,
  signature: z.strictObject({
    algorithm: z.literal('Ed25519'),
    keyId: keyIdSchema,
    value: signatureValueSchema,
  }),
});

export const workshopDymodProtectedSignatureSchemaV1 = z.strictObject({
  context: z.literal(WORKSHOP_DYMOD_SIGNATURE_CONTEXT),
  schemaVersion: z.literal(WORKSHOP_DYMOD_SCHEMA_VERSION),
  algorithm: z.literal('Ed25519'),
  keyId: keyIdSchema,
  payload: workshopDymodManifestPayloadSchemaV1,
});

const releaseEntrySchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('worldbook'),
    defaultEnabled: z.boolean(),
    content: workshopDymodWorldbookEntrySchemaV1,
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
    : entry.type === 'character'
      ? entry.content.worldbook.enabled
      : entry.content.enabled;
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
  pathname: z.string().max(512).regex(
    /^packages\/[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\/releases\/(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\/assets\/[0-9a-f]{64}\.webp$/u,
  ),
  normalizerVersion: z.enum([
    'sharp-static-webp-v1',
    'sharp-static-lossless-webp-v2',
  ]),
  blobId: blobIdSchema,
  sha256: sha256Schema,
  byteLength: z.number().int().positive()
    .max(WORKSHOP_DYMOD_LIMITS.imageBytes).safe(),
  mediaType: z.literal('image/webp'),
  width: z.number().int().positive().max(4_096).safe(),
  height: z.number().int().positive().max(4_096).safe(),
}).superRefine((asset, context) => {
  if (asset.blobId !== `sha256:${asset.sha256}`) {
    context.addIssue({
      code: 'custom',
      path: ['blobId'],
      message: 'Release asset Blob ID must match its SHA-256',
    });
  }
  if (!asset.pathname.endsWith(`/assets/${asset.sha256}.webp`)) {
    context.addIssue({
      code: 'custom',
      path: ['pathname'],
      message: 'Release asset pathname must contain its SHA-256',
    });
  }
});

export const workshopReleaseDocumentSchemaV1 = z.strictObject({
  schemaVersion: z.literal(1),
  package: workshopDymodPackageIdentitySchemaV1,
  summary: packageSummarySchema,
  artifact: workshopTavernArtifactIdentitySchemaV1,
  dependencies: relationMapSchema,
  conflicts: relationMapSchema,
  entries: z.record(entryIdSchema, releaseEntrySchema)
    .refine((entries) => Object.keys(entries).length > 0)
    .refine((entries) => Object.keys(entries).length <= 4_096),
  ordering: z.strictObject({
    worldbookOrder: z.array(entryIdSchema),
    regexOrder: z.array(entryIdSchema),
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
}).superRefine((document, context) => {
  if (Object.keys(document.dependencies).length === 0) {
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
});

const releaseAssetSchemaV2 = z.strictObject({
  ...releaseAssetSchema.shape,
  normalizerVersion: z.enum([
    'sharp-static-webp-v1',
    'sharp-static-lossless-webp-v2',
    'sharp-static-cover-webp-v1',
  ]),
  blurDataURL: z.string().max(2_048).regex(
    /^data:image\/webp;base64,(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u,
  ),
});

export const workshopReleaseDocumentSchemaV2 = z.strictObject({
  ...workshopReleaseDocumentSchemaV1.shape,
  schemaVersion: z.literal(2),
  assets: z.record(assetIdSchema, releaseAssetSchemaV2)
    .refine(
      (assets) => Object.keys(assets).length <= WORKSHOP_DYMOD_LIMITS.imageCount,
    ),
}).superRefine((document, context) => {
  const historical = workshopReleaseDocumentSchemaV1.safeParse({
    ...document,
    schemaVersion: 1,
    assets: Object.fromEntries(Object.entries(document.assets).map(
      ([assetId, { blurDataURL: _blurDataURL, ...asset }]) => [
        assetId,
        {
          ...asset,
          normalizerVersion:
            asset.normalizerVersion === 'sharp-static-cover-webp-v1'
              ? 'sharp-static-webp-v1'
              : asset.normalizerVersion,
        },
      ],
    )),
  });
  if (historical.success) return;
  for (const issue of historical.error.issues) {
    context.addIssue({
      code: 'custom',
      path: issue.path,
      message: issue.message,
    });
  }
});

export const workshopReleaseDocumentPersistedSchema = z.union([
  workshopReleaseDocumentSchemaV1,
  workshopReleaseDocumentSchemaV2,
]);

export function projectWorkshopReleaseDocumentToV1(
  document: WorkshopReleaseDocument,
): WorkshopReleaseDocumentV1 {
  if (document.schemaVersion === 1) return document;
  return workshopReleaseDocumentSchemaV1.parse({
    ...document,
    schemaVersion: 1,
    assets: Object.fromEntries(Object.entries(document.assets).map(
      ([assetId, { blurDataURL: _blurDataURL, ...asset }]) => [
        assetId,
        {
          ...asset,
          normalizerVersion:
            asset.normalizerVersion === 'sharp-static-cover-webp-v1'
              ? 'sharp-static-webp-v1'
              : asset.normalizerVersion,
        },
      ],
    )),
  });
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
export type WorkshopDymodRegexEntryV1 = z.infer<
  typeof workshopDymodRegexEntrySchemaV1
>;
export type WorkshopReleaseDocumentV1 = z.infer<
  typeof workshopReleaseDocumentSchemaV1
>;
export type WorkshopReleaseDocumentV2 = z.infer<
  typeof workshopReleaseDocumentSchemaV2
>;
export type WorkshopReleaseDocument = z.infer<
  typeof workshopReleaseDocumentPersistedSchema
>;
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
  if (type === 'worldbook') return workshopDymodWorldbookEntrySchemaV1;
  if (type === 'character') return workshopDymodCharacterEntrySchemaV1;
  return workshopDymodRegexEntrySchemaV1;
}
