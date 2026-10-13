import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import {
  imageCommentSchema,
  imageNameSchema,
} from '@daoyuan/catalog/images';
import { z } from 'zod';
import { openingPresetContentMapSchema } from '@daoyuan/catalog/opening/contracts';

import {
  regexEntrySchemaV1,
  regexPlacementSchemaV1,
  worldbookEntrySchemaV1,
  worldbookExtensionsSchemaV1,
  worldbookEntityDisplayNameSchemaV1,
} from './entries';
import { assetPathSchemaV1 } from './manifest';
import {
  assetIdSchema,
  blobIdSchema,
  displayTextSchema,
  entryIdSchema,
  labelSchema,
  normalizedTextSchema,
  packageSummaryInputSchema,
  packageTitleInputSchema,
} from './primitives';
import { workshopPackageTagsSchema } from './package-tags';

export const AuthoringDraftSchemaVersion = 2 as const;

export const draftRegexEntrySchemaV1 = z.strictObject({
  ...regexEntrySchemaV1.shape,
  substituteRegex: z.union([z.number().int(), normalizedTextSchema]),
  minDepth: z.union([z.number().int(), normalizedTextSchema, z.null()]),
  maxDepth: z.union([z.number().int(), normalizedTextSchema, z.null()]),
  scriptName: displayTextSchema,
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

export const draftWorldbookEntrySchemaV1 = z.strictObject({
  ...worldbookEntrySchemaV1.shape,
  comment: displayTextSchema,
  insertion_order: draftIntegerInputSchema,
  position: z.union([z.enum(['before_char', 'after_char']), z.literal('')]),
  extensions: draftWorldbookExtensionsSchemaV1,
});

const draftImageNameInputSchema = z.union([
  imageNameSchema,
  z.literal(''),
]);

const draftImageCommentInputSchema = z.union([
  imageCommentSchema,
  z.literal(''),
]);

const draftEntityNameInputSchema = z.union([
  worldbookEntityDisplayNameSchemaV1,
  z.literal(''),
]);

export const draftSourceImageSchemaV1 = z.strictObject({
  assetId: assetIdSchema.nullable(),
  theme: draftImageNameInputSchema,
  tags: z.array(draftImageNameInputSchema).refine(
    (tags) => new Set(tags).size === tags.length,
    'Image tags must be unique',
  ),
  comment: draftImageCommentInputSchema.optional(),
});

export const draftWorldbookEntitySchemaV1 = z.strictObject({
  displayName: draftEntityNameInputSchema,
  worldbook: draftWorldbookEntrySchemaV1,
  images: z.array(draftSourceImageSchemaV1),
});

export const draftCharacterEntrySchemaV1 = draftWorldbookEntitySchemaV1;

export const draftEntrySchemaV1 = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('worldbook'),
    content: draftWorldbookEntitySchemaV1,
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
  label: displayTextSchema,
  path: assetPathSchemaV1,
  blobId: blobIdSchema,
  source: draftAssetSourceSchemaV1,
});

export const draftStylePathSchemaV1 = z.string().regex(/^assets\/[a-z][a-z0-9_-]*\.css$/);

function addExactOrderingIssues(
  actual: readonly string[],
  expected: readonly string[],
  path: readonly (string | number)[],
  context: z.RefinementCtx,
): void {
  const actualSet = new Set(actual);
  const expectedSet = new Set(expected);
  if (actualSet.size !== actual.length) {
    context.addIssue({
      code: 'custom',
      path: [...path],
      message: 'Ordering values must be unique',
    });
  }
  if (
    actualSet.size !== expectedSet.size
    || [...actualSet].some((value) => !expectedSet.has(value))
  ) {
    context.addIssue({
      code: 'custom',
      path: [...path],
      message: 'Ordering must be an exact permutation of its managed content',
    });
  }
}

function addUniqueIdentityIssue<Value extends string | number>(
  seen: Set<Value>,
  value: Value,
  path: readonly (string | number)[],
  message: string,
  context: z.RefinementCtx,
): void {
  if (seen.has(value)) {
    context.addIssue({ code: 'custom', path: [...path], message });
  }
  seen.add(value);
}

export const authoringDraftAssetsSchemaV1 = z.record(assetIdSchema, draftAssetSchemaV1).superRefine((assets, context) => {
  const assetPaths = new Set<string>();
  for (const [assetId, asset] of Object.entries(assets)) {
    if (assetPaths.has(asset.path)) {
      context.addIssue({ code: 'custom', path: [assetId, 'path'], message: 'Asset virtual paths must be unique within a Draft' });
    }
    assetPaths.add(asset.path);
    if (asset.source.blobId !== asset.blobId) {
      context.addIssue({ code: 'custom', path: [assetId, 'source', 'blobId'], message: 'Asset source blobId must match the current asset blobId' });
    }
    if (asset.source.kind === 'inherited_release' && asset.source.assetId !== assetId) {
      context.addIssue({ code: 'custom', path: [assetId, 'source', 'assetId'], message: 'Inherited source assetId must match its draft asset key' });
    }
  }
});

export const authoringDraftDataSchemaV1 = z.object({
  version: normalizedTextSchema,
  displayName: packageTitleInputSchema,
  summary: packageSummaryInputSchema,
  tags: workshopPackageTagsSchema,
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
  assets: authoringDraftAssetsSchemaV1,
}).superRefine(({ assets, entries, ordering, styles }, context) => {
  addExactOrderingIssues(
    ordering.worldbookOrder,
    Object.entries(entries)
      .filter(([, entry]) => entry.type !== 'regex')
      .map(([entryId]) => entryId),
    ['ordering', 'worldbookOrder'],
    context,
  );
  addExactOrderingIssues(
    ordering.regexOrder,
    Object.entries(entries)
      .filter(([, entry]) => entry.type === 'regex')
      .map(([entryId]) => entryId),
    ['ordering', 'regexOrder'],
    context,
  );
  addExactOrderingIssues(
    ordering.styleOrder,
    Object.keys(styles),
    ['ordering', 'styleOrder'],
    context,
  );

  const worldbookLocalIds = new Set<number>();
  const regexLocalIds = new Set<string>();
  for (const [entryId, entry] of Object.entries(entries)) {
    if (entry.type === 'regex') {
      addUniqueIdentityIssue(
        regexLocalIds,
        entry.content.id,
        ['entries', entryId, 'content', 'id'],
        'Regex IDs must be unique within a Draft',
        context,
      );
      continue;
    }

    const worldbook = entry.content.worldbook;
    addUniqueIdentityIssue(
      worldbookLocalIds,
      worldbook.id,
      [
        'entries',
        entryId,
        'content',
        'worldbook',
        'id',
      ],
      'Worldbook numeric IDs must be unique within a Draft',
      context,
    );

    entry.content.images.forEach(({ assetId }, index) => {
      if (assetId !== null && !(assetId in assets)) {
        context.addIssue({
          code: 'custom',
          path: ['entries', entryId, 'content', 'images', index, 'assetId'],
          message: 'Entry image references must resolve in the current Draft',
        });
      }
    });
  }
});

export const authoringDraftEnvelopeSchemaV1 = createEnvelopeSchema(
  1,
  authoringDraftDataSchemaV1,
);

export const authoringDraftDataSchemaV2 = authoringDraftDataSchemaV1.safeExtend({
  openingPresets: openingPresetContentMapSchema,
  ordering: authoringDraftDataSchemaV1.shape.ordering.extend({
    openingPresetOrder: z.array(entryIdSchema),
  }),
}).superRefine((draft, context) => {
  addExactOrderingIssues(draft.ordering.openingPresetOrder,
    Object.keys(draft.openingPresets), ['ordering', 'openingPresetOrder'], context);
});

export const authoringDraftEnvelopeSchemaV2 = createEnvelopeSchema(2, authoringDraftDataSchemaV2);
export const authoringDraftOpeningPresetsSliceValueSchemaV2 = z.object({
  openingPresets: authoringDraftDataSchemaV2.shape.openingPresets,
  openingPresetOrder: authoringDraftDataSchemaV2.shape.ordering.shape.openingPresetOrder,
}).superRefine((value, context) => {
  addExactOrderingIssues(value.openingPresetOrder, Object.keys(value.openingPresets), ['openingPresetOrder'], context);
});
export function migrateAuthoringDraftV1(data: AuthoringDraftDataV1): AuthoringDraftDataV2 {
  return { ...data, openingPresets: {}, ordering: { ...data.ordering, openingPresetOrder: [] } };
}
export const authoringDraftCodec = createVersionedEnvelopeCodec({
  schemaVersion: AuthoringDraftSchemaVersion,
  dataSchema: authoringDraftDataSchemaV2,
  persistedSchema: z.union([authoringDraftEnvelopeSchemaV1, authoringDraftEnvelopeSchemaV2]),
  migrate: (persisted) => persisted.schemaVersion === 1
    ? migrateAuthoringDraftV1(persisted.data) : persisted.data,
});
export type AuthoringDraftDataV2 = z.infer<typeof authoringDraftDataSchemaV2>;

export type DraftEntryV1 = z.infer<typeof draftEntrySchemaV1>;
export type DraftAssetSourceV1 = z.infer<typeof draftAssetSourceSchemaV1>;
export type DraftAssetV1 = z.infer<typeof draftAssetSchemaV1>;
export type AuthoringDraftDataV1 = z.infer<typeof authoringDraftDataSchemaV1>;

export type ReadonlyAuthoringDraftDataV1 = Readonly<AuthoringDraftDataV1>;

export type ReadonlyAuthoringDraftDataV2 = Readonly<AuthoringDraftDataV2>;
