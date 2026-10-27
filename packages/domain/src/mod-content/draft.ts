import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import {
  imageCommentSchema,
  imageNameSchema,
} from '@daoyuan/content/images';
import { z } from 'zod';
import { openingPresetContentMapSchema } from '@daoyuan/domain/opening/contracts';

import {
  regexEntrySchemaV1,
  regexPlacementSchemaV1,
  scriptEntrySchemaV1,
  worldbookEntrySchemaV1,
  worldbookExtensionsSchemaV1,
  worldbookEntityDisplayNameSchemaV1,
} from './entries';
import { workshopEntryOrderingKey } from '@daoyuan/domain/dymod/entry-kinds';
import { assetPathSchemaV1 } from './manifest';
import {
  assetIdSchema,
  blobIdSchema,
  displayTextSchema,
  entryIdSchema,
  entryTextSchema,
  labelSchema,
  normalizedTextSchema,
  packageSummaryInputSchema,
  packageTitleInputSchema,
} from './primitives';
import { workshopPackageTagsSchema } from '@daoyuan/domain/dymod/package-tags';

export const AuthoringDraftSchemaVersion = 3 as const;

export const draftRegexEntrySchemaV1 = z.strictObject({
  ...regexEntrySchemaV1.shape,
  substituteRegex: z.union([z.number().int(), normalizedTextSchema]),
  minDepth: z.union([z.number().int(), normalizedTextSchema, z.null()]),
  maxDepth: z.union([z.number().int(), normalizedTextSchema, z.null()]),
  scriptName: entryTextSchema,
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
  comment: entryTextSchema,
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

const draftCharacterEntrySchemaV1 = draftWorldbookEntitySchemaV1;

const draftWorldbookEntryMemberSchemaV1 = z.strictObject({
  type: z.literal('worldbook'),
  content: draftWorldbookEntitySchemaV1,
});
const draftCharacterEntryMemberSchemaV1 = z.strictObject({
  type: z.literal('character'),
  content: draftCharacterEntrySchemaV1,
});
const draftRegexEntryMemberSchemaV1 = z.strictObject({
  type: z.literal('regex'),
  content: draftRegexEntrySchemaV1,
});

/** Shipped Draft v1/v2 entry union; it never contains script entries. */
export const draftEntrySchemaV1 = z.discriminatedUnion('type', [
  draftWorldbookEntryMemberSchemaV1,
  draftCharacterEntryMemberSchemaV1,
  draftRegexEntryMemberSchemaV1,
]);

/** Incomplete Drafts may keep an empty script name; submission requires a label. */
export const draftScriptEntrySchemaV1 = z.strictObject({
  ...scriptEntrySchemaV1.shape,
  name: entryTextSchema,
});

/** Draft v3 adds native Tavern Helper script entries. */
export const draftEntrySchemaV3 = z.discriminatedUnion('type', [
  draftWorldbookEntryMemberSchemaV1,
  draftCharacterEntryMemberSchemaV1,
  draftRegexEntryMemberSchemaV1,
  z.strictObject({
    type: z.literal('script'),
    content: draftScriptEntrySchemaV1,
  }),
]);

const inheritedReleaseAssetSourceSchemaV1 = z.strictObject({
  kind: z.literal('inherited_release'),
  releaseId: z.uuidv7(),
  assetId: assetIdSchema,
  blobId: blobIdSchema,
});

const draftPrivateAssetSourceSchemaV1 = z.strictObject({
  kind: z.literal('draft_private'),
  privateObjectId: z.uuidv7(),
  blobId: blobIdSchema,
});

const draftAssetSourceSchemaV1 = z.discriminatedUnion('kind', [
  inheritedReleaseAssetSourceSchemaV1,
  draftPrivateAssetSourceSchemaV1,
]);

const draftAssetSchemaV1 = z.strictObject({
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

const authoringDraftAssetsSchemaV1 = z.record(assetIdSchema, draftAssetSchemaV1).superRefine((assets, context) => {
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

type AuthoringDraftContentRefinementInput = Readonly<{
  assets: Readonly<Record<string, DraftAssetV1>>;
  entries: Readonly<Record<string, DraftEntryV3>>;
  ordering: Readonly<{
    worldbookOrder: readonly string[];
    regexOrder: readonly string[];
    styleOrder: readonly string[];
    scriptOrder?: readonly string[];
  }>;
  styles: Readonly<Record<string, string>>;
}>;

/**
 * Shared Draft content invariants. Shipped v1/v2 entry unions never contain
 * script entries and carry no script ordering, so their accepted set is
 * unchanged; v3 additionally binds `scriptOrder` to its script entries.
 */
function refineAuthoringDraftContent(
  { assets, entries, ordering, styles }: AuthoringDraftContentRefinementInput,
  context: z.RefinementCtx,
): void {
  const entriesInOrdering = (key: 'worldbookOrder' | 'regexOrder' | 'scriptOrder') => (
    Object.entries(entries)
      .filter(([, entry]) => workshopEntryOrderingKey(entry.type) === key)
      .map(([entryId]) => entryId)
  );
  addExactOrderingIssues(
    ordering.worldbookOrder,
    entriesInOrdering('worldbookOrder'),
    ['ordering', 'worldbookOrder'],
    context,
  );
  addExactOrderingIssues(
    ordering.regexOrder,
    entriesInOrdering('regexOrder'),
    ['ordering', 'regexOrder'],
    context,
  );
  if (ordering.scriptOrder !== undefined) {
    addExactOrderingIssues(
      ordering.scriptOrder,
      entriesInOrdering('scriptOrder'),
      ['ordering', 'scriptOrder'],
      context,
    );
  }
  addExactOrderingIssues(
    ordering.styleOrder,
    Object.keys(styles),
    ['ordering', 'styleOrder'],
    context,
  );

  const worldbookLocalIds = new Set<number>();
  const regexLocalIds = new Set<string>();
  for (const [entryId, entry] of Object.entries(entries)) {
    if (entry.type === 'script') continue;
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
}

const authoringDraftDataShapeV1 = {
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
} as const;

export const authoringDraftDataSchemaV1 = z.object(authoringDraftDataShapeV1)
  .superRefine(refineAuthoringDraftContent);

export const authoringDraftEnvelopeSchemaV1 = createEnvelopeSchema(
  1,
  authoringDraftDataSchemaV1,
);

export const authoringDraftDataSchemaV2 = authoringDraftDataSchemaV1.safeExtend({
  openingPresets: openingPresetContentMapSchema,
  ordering: authoringDraftDataSchemaV1.shape.ordering.extend({
    openingPresetOrder: z.array(entryIdSchema),
  }),
}).superRefine((draft, context) => refineOpeningPresetOrdering(draft, context));

export const authoringDraftEnvelopeSchemaV2 = createEnvelopeSchema(2, authoringDraftDataSchemaV2);

function refineOpeningPresetOrdering(
  draft: Readonly<{
    openingPresets: Readonly<Record<string, unknown>>;
    ordering: Readonly<{ openingPresetOrder: readonly string[] }>;
  }>,
  context: z.RefinementCtx,
): void {
  addExactOrderingIssues(draft.ordering.openingPresetOrder,
    Object.keys(draft.openingPresets), ['ordering', 'openingPresetOrder'], context);
}

/** Draft v3 adds script entries and their presentation and storage order. */
export const authoringDraftDataSchemaV3 = z.object({
  ...authoringDraftDataShapeV1,
  entries: z.record(entryIdSchema, draftEntrySchemaV3),
  openingPresets: openingPresetContentMapSchema,
  ordering: z.strictObject({
    ...authoringDraftDataShapeV1.ordering.shape,
    openingPresetOrder: z.array(entryIdSchema),
    scriptOrder: z.array(entryIdSchema),
  }),
}).superRefine(refineAuthoringDraftContent).superRefine(refineOpeningPresetOrdering);

export const authoringDraftEnvelopeSchemaV3 = createEnvelopeSchema(3, authoringDraftDataSchemaV3);
export const authoringDraftOpeningPresetsSliceValueSchemaV2 = z.object({
  openingPresets: authoringDraftDataSchemaV2.shape.openingPresets,
  openingPresetOrder: authoringDraftDataSchemaV2.shape.ordering.shape.openingPresetOrder,
}).superRefine((value, context) => {
  addExactOrderingIssues(value.openingPresetOrder, Object.keys(value.openingPresets), ['openingPresetOrder'], context);
});
function migrateAuthoringDraftV1(data: AuthoringDraftDataV1): AuthoringDraftDataV2 {
  return { ...data, openingPresets: {}, ordering: { ...data.ordering, openingPresetOrder: [] } };
}
function migrateAuthoringDraftV2(data: AuthoringDraftDataV2): AuthoringDraftDataV3 {
  return { ...data, ordering: { ...data.ordering, scriptOrder: [] } };
}
export const authoringDraftCodec = createVersionedEnvelopeCodec({
  schemaVersion: AuthoringDraftSchemaVersion,
  dataSchema: authoringDraftDataSchemaV3,
  persistedSchema: z.union([
    authoringDraftEnvelopeSchemaV1,
    authoringDraftEnvelopeSchemaV2,
    authoringDraftEnvelopeSchemaV3,
  ]),
  migrate: (persisted) => {
    if (persisted.schemaVersion === 3) return persisted.data;
    return migrateAuthoringDraftV2(persisted.schemaVersion === 1
      ? migrateAuthoringDraftV1(persisted.data)
      : persisted.data);
  },
});
export type AuthoringDraftDataV2 = z.infer<typeof authoringDraftDataSchemaV2>;
export type AuthoringDraftDataV3 = z.infer<typeof authoringDraftDataSchemaV3>;

export type DraftEntryV1 = z.infer<typeof draftEntrySchemaV1>;
export type DraftEntryV3 = z.infer<typeof draftEntrySchemaV3>;
export type DraftAssetSourceV1 = z.infer<typeof draftAssetSourceSchemaV1>;
export type DraftAssetV1 = z.infer<typeof draftAssetSchemaV1>;
type AuthoringDraftDataV1 = z.infer<typeof authoringDraftDataSchemaV1>;

export type ReadonlyAuthoringDraftDataV3 = Readonly<AuthoringDraftDataV3>;
