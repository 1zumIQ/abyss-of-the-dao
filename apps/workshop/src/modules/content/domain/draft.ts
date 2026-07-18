import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  characterEntrySchemaV1,
  regexEntrySchemaV1,
  regexPlacementSchemaV1,
  worldbookEntrySchemaV1,
  worldbookExtensionsSchemaV1,
} from './entries';
import { assetPathSchemaV1 } from './manifest';
import {
  assetIdSchema,
  blobIdSchema,
  entryIdSchema,
  labelSchema,
  normalizedTextSchema,
  variantIdSchema,
} from './primitives';

export const AuthoringDraftSchemaVersion = 1 as const;

const draftRegexEntrySchemaV1 = z.strictObject({
  ...regexEntrySchemaV1.shape,
  substituteRegex: z.union([z.number().int(), normalizedTextSchema]),
  minDepth: z.union([z.number().int(), normalizedTextSchema, z.null()]),
  maxDepth: z.union([z.number().int(), normalizedTextSchema, z.null()]),
  scriptName: normalizedTextSchema,
  findRegex: normalizedTextSchema,
  placement: z.array(regexPlacementSchemaV1),
});

const draftIntegerInputSchema = z.union([z.number().int(), normalizedTextSchema]);
const draftNullableIntegerInputSchema = z.union([
  z.number().int(),
  normalizedTextSchema,
  z.null(),
]);

const draftWorldbookExtensionsSchemaV1 = z.strictObject({
  ...worldbookExtensionsSchemaV1.shape,
  position: draftIntegerInputSchema,
  display_index: draftIntegerInputSchema,
  probability: draftIntegerInputSchema,
  depth: draftIntegerInputSchema,
  selectiveLogic: draftIntegerInputSchema,
  group_weight: draftIntegerInputSchema,
  delay_until_recursion: z.union([
    z.boolean(),
    z.number().int(),
    normalizedTextSchema,
  ]),
  scan_depth: draftNullableIntegerInputSchema,
  role: draftIntegerInputSchema,
  sticky: draftNullableIntegerInputSchema,
  cooldown: draftNullableIntegerInputSchema,
  delay: draftNullableIntegerInputSchema,
});

const draftWorldbookEntrySchemaV1 = z.strictObject({
  ...worldbookEntrySchemaV1.shape,
  insertion_order: draftIntegerInputSchema,
  position: z.union([z.enum(['before_char', 'after_char']), z.literal('')]),
  extensions: draftWorldbookExtensionsSchemaV1,
});

const draftPortraitVariantSchemaV1 = z.strictObject({
  id: variantIdSchema,
  label: normalizedTextSchema,
  image: assetIdSchema.nullable(),
});

const draftCharacterEntrySchemaV1 = z.strictObject({
  ...characterEntrySchemaV1.shape,
  displayName: normalizedTextSchema,
  worldbook: draftWorldbookEntrySchemaV1,
  portrait: assetIdSchema.nullable(),
  portraitVariants: z.array(draftPortraitVariantSchemaV1),
});

export const draftEntrySchemaV1 = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('worldbook'),
    content: draftWorldbookEntrySchemaV1,
  }),
  z.strictObject({
    type: z.literal('character'),
    content: draftCharacterEntrySchemaV1,
  }),
  z.strictObject({
    type: z.literal('regex'),
    content: draftRegexEntrySchemaV1,
  }),
]);

export const inheritedReleaseAssetSourceSchemaV1 = z.strictObject({
  kind: z.literal('inherited_release'),
  releaseId: z.uuidv7(),
  assetId: assetIdSchema,
  blobId: blobIdSchema,
});

export const draftPrivateAssetSourceSchemaV1 = z.strictObject({
  kind: z.literal('draft_private'),
  privateObjectId: z.uuidv7(),
  blobId: blobIdSchema,
});

export const draftAssetSourceSchemaV1 = z.discriminatedUnion('kind', [
  inheritedReleaseAssetSourceSchemaV1,
  draftPrivateAssetSourceSchemaV1,
]);

export const draftAssetSchemaV1 = z.strictObject({
  label: normalizedTextSchema,
  path: assetPathSchemaV1,
  blobId: blobIdSchema,
  source: draftAssetSourceSchemaV1,
});

export const draftStylePathSchemaV1 = z.string().regex(/^assets\/[a-z][a-z0-9_-]*\.css$/);

export const authoringDraftDataSchemaV1 = z.strictObject({
  version: normalizedTextSchema,
  displayName: normalizedTextSchema,
  summary: normalizedTextSchema,
  dependencies: z.record(labelSchema, normalizedTextSchema),
  conflicts: z.record(labelSchema, normalizedTextSchema),
  entries: z.record(entryIdSchema, draftEntrySchemaV1),
  ordering: z.strictObject({
    worldbookOrder: z.array(entryIdSchema),
    regexOrder: z.array(entryIdSchema),
    styleOrder: z.array(draftStylePathSchemaV1),
  }),
  readme: normalizedTextSchema.nullable(),
  styles: z.record(draftStylePathSchemaV1, normalizedTextSchema),
  assets: z.record(assetIdSchema, draftAssetSchemaV1),
}).superRefine(({ assets }, context) => {
  for (const [assetId, asset] of Object.entries(assets)) {
    if (asset.source.blobId !== asset.blobId) {
      context.addIssue({
        code: 'custom',
        path: ['assets', assetId, 'source', 'blobId'],
        message: 'Asset source blobId must match the current asset blobId',
      });
    }
    if (asset.source.kind === 'inherited_release' && asset.source.assetId !== assetId) {
      context.addIssue({
        code: 'custom',
        path: ['assets', assetId, 'source', 'assetId'],
        message: 'Inherited source assetId must match its draft asset key',
      });
    }
  }
});

export const authoringDraftEnvelopeSchemaV1 = createEnvelopeSchema(
  AuthoringDraftSchemaVersion,
  authoringDraftDataSchemaV1,
).strict();

/**
 * V1 has no historic Workshop data to invent a migration for. The persisted
 * union intentionally contains only V1; future versions add their decoder and
 * pure migration here while current encoding stays single-version.
 */
export const authoringDraftCodec = createVersionedEnvelopeCodec({
  schemaVersion: AuthoringDraftSchemaVersion,
  dataSchema: authoringDraftDataSchemaV1,
  persistedSchema: authoringDraftEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export type DraftEntryV1 = z.infer<typeof draftEntrySchemaV1>;
export type DraftAssetSourceV1 = z.infer<typeof draftAssetSourceSchemaV1>;
export type DraftAssetV1 = z.infer<typeof draftAssetSchemaV1>;
export type AuthoringDraftDataV1 = z.infer<typeof authoringDraftDataSchemaV1>;
