import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import { openingPresetContentMapSchema } from '@daoyuan/catalog/opening/contracts';

import {
  assetIdSchema,
  assetPathSchemaV1,
  authoringDraftEnvelopeSchemaV1,
  authoringDraftCodec,
  blobIdSchema,
  characterEntrySchemaV1,
  dlcPackageSchemaV1,
  draftStylePathSchemaV1,
  displayLabelSchema,
  entryIdSchema,
  labelSchema,
  normalizedTextSchema,
  modPackageSchemaV1,
  packageIdentitySchemaV1,
  packageSummarySchema,
  packageTitleSchema,
  packageNameFromId,
  packageTypeSchemaV1,
  packageVersionSchema,
  publisherIdFromModPackageId,
  regexEntrySchemaV1,
  semverRangeSchema,
  workshopPackageTagsSchema,
  worldbookEntitySchemaV1,
  type DraftEntryV1,
} from '@/modules/content/domain';

import {
  validationAssetSourceSchemaV1,
  type ValidationSnapshotDataV2,
} from './contracts';

export const SubmissionContentSchemaVersion = 2 as const;
export const SubmissionReviewQueueSummarySchemaVersion = 1 as const;
export const MAX_SUBMISSION_REVIEW_QUEUE_SUMMARY_BYTES = 1_024;

const submissionEntrySchemaV1 = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('worldbook'),
    content: worldbookEntitySchemaV1,
  }),
  z.strictObject({
    type: z.literal('character'),
    content: characterEntrySchemaV1,
  }),
  z.strictObject({
    type: z.literal('regex'),
    content: regexEntrySchemaV1,
  }),
]);

const submissionAssetSchemaV1 = z.strictObject({
  label: displayLabelSchema,
  path: assetPathSchemaV1,
  blobId: blobIdSchema,
  source: validationAssetSourceSchemaV1,
});

const packageIdSchemaV1 = z.union([
  dlcPackageSchemaV1.shape.id,
  modPackageSchemaV1.shape.id,
]);

/**
 * Minimal immutable source shared by validation snapshots and PackageRelease
 * authoring snapshots. Keeping this projection boundary versioned prevents
 * release diff reconstruction from copying normalization rules.
 */
const submissionProjectionSourceBaseSchemaV1 = z.strictObject({
  packageId: packageIdSchemaV1,
  packageType: z.enum(['dlc', 'mod']),
  baseReleaseId: z.uuidv7().nullable(),
  draft: authoringDraftEnvelopeSchemaV1,
  assetSources: z.record(assetIdSchema, validationAssetSourceSchemaV1),
});
const submissionProjectionSourceBaseSchemaV2 = z.strictObject({ ...submissionProjectionSourceBaseSchemaV1.shape, draft: authoringDraftCodec.decodedSchema });
function refineSubmissionProjectionSource(source: z.infer<typeof submissionProjectionSourceBaseSchemaV1> | z.infer<typeof submissionProjectionSourceBaseSchemaV2>, context: z.RefinementCtx): void {
  if (!source.packageId.startsWith(`${source.packageType}:`)) {
    context.addIssue({
      code: 'custom',
      path: ['packageType'],
      message: 'Package type must match the package ID namespace',
    });
  }

  const draftAssetIds = Object.keys(source.draft.data.assets);
  const sourceAssetIds = Object.keys(source.assetSources);
  const draftAssetIdSet = new Set(draftAssetIds);
  if (
    draftAssetIds.length !== sourceAssetIds.length
    || sourceAssetIds.some((assetId) => !draftAssetIdSet.has(assetId))
  ) {
    context.addIssue({
      code: 'custom',
      path: ['assetSources'],
      message: 'Asset sources must exactly cover the authoring Draft',
    });
  }

  for (const [assetId, asset] of Object.entries(source.draft.data.assets)) {
    const frozen = source.assetSources[assetId];
    if (!frozen) continue;
    if (frozen.blobId !== asset.blobId || frozen.kind !== asset.source.kind) {
      context.addIssue({
        code: 'custom',
        path: ['assetSources', assetId],
        message: 'Asset source must match the authoring Draft binding',
      });
    }
    if (
      frozen.kind === 'draft_private'
      && asset.source.kind === 'draft_private'
      && frozen.privateObjectId !== asset.source.privateObjectId
    ) {
      context.addIssue({
        code: 'custom',
        path: ['assetSources', assetId, 'privateObjectId'],
        message: 'Private asset identity must match the authoring Draft binding',
      });
    }
    if (
      frozen.kind === 'inherited_release'
      && asset.source.kind === 'inherited_release'
      && (
        frozen.releaseId !== asset.source.releaseId
        || frozen.assetId !== asset.source.assetId
        || frozen.assetId !== assetId
        || source.baseReleaseId !== frozen.releaseId
      )
    ) {
      context.addIssue({
        code: 'custom',
        path: ['assetSources', assetId],
        message: 'Inherited asset identity must match the authoring release binding',
      });
    }
  }
}
export const submissionProjectionSourceSchemaV1 = submissionProjectionSourceBaseSchemaV1.superRefine(refineSubmissionProjectionSource);
export const submissionProjectionSourceSchemaV2 = submissionProjectionSourceBaseSchemaV2.superRefine(refineSubmissionProjectionSource);


export const submissionContentDataSchemaV1 = z.object({
  package: packageIdentitySchemaV1,
  summary: packageSummarySchema,
  tags: workshopPackageTagsSchema,
  dependencies: z.record(labelSchema, semverRangeSchema).refine(
    (relations) => Object.keys(relations).length > 0,
    { message: 'A submission must declare at least one dependency' },
  ),
  conflicts: z.record(labelSchema, semverRangeSchema),
  entries: z.record(entryIdSchema, submissionEntrySchemaV1).refine(
    (entries) => Object.keys(entries).length > 0,
    { message: 'A submission must contain at least one entry' },
  ),
  ordering: z.strictObject({
    worldbookOrder: z.array(entryIdSchema),
    regexOrder: z.array(entryIdSchema),
    styleOrder: z.array(draftStylePathSchemaV1),
  }),
  readme: normalizedTextSchema.nullable(),
  styles: z.record(draftStylePathSchemaV1, normalizedTextSchema),
  assets: z.record(assetIdSchema, submissionAssetSchemaV1),
});

export const submissionContentEnvelopeSchemaV1 = createEnvelopeSchema(
  1,
  submissionContentDataSchemaV1,
);

export const submissionContentDataSchemaV2 = submissionContentDataSchemaV1.extend({
  dependencies: z.record(labelSchema, semverRangeSchema),
  entries: z.record(entryIdSchema, submissionEntrySchemaV1),
  openingPresets: openingPresetContentMapSchema,
  ordering: submissionContentDataSchemaV1.shape.ordering.extend({ openingPresetOrder: z.array(entryIdSchema) }),
}).superRefine((content, context) => {
  const presets = Object.keys(content.openingPresets);
  if (Object.keys(content.entries).length + presets.length === 0) context.addIssue({ code: 'custom', path: ['openingPresets'], message: 'A submission must contain runtime content or an opening preset' });
  if (Object.keys(content.entries).length > 0 && Object.keys(content.dependencies).length === 0) context.addIssue({ code: 'custom', path: ['dependencies'], message: 'Runtime content must declare a dependency path' });
  const order = content.ordering.openingPresetOrder;
  if (order.length !== presets.length || new Set(order).size !== order.length || order.some((id) => !Object.hasOwn(content.openingPresets, id))) context.addIssue({ code: 'custom', path: ['ordering', 'openingPresetOrder'], message: 'Opening preset ordering must be an exact permutation' });
});
export const submissionContentEnvelopeSchemaV2 = createEnvelopeSchema(2, submissionContentDataSchemaV2);
export const submissionContentCodec = createVersionedEnvelopeCodec({
  schemaVersion: SubmissionContentSchemaVersion,
  dataSchema: submissionContentDataSchemaV2,
  persistedSchema: z.union([submissionContentEnvelopeSchemaV1, submissionContentEnvelopeSchemaV2]),
  migrate: (persisted) => persisted.schemaVersion === 2 ? persisted.data : { ...persisted.data, openingPresets: {}, ordering: { ...persisted.data.ordering, openingPresetOrder: [] } },
});
export type SubmissionContentDataV2 = z.infer<typeof submissionContentDataSchemaV2>;


/**
 * Bounded immutable projection used by review queue pages. Full submission
 * content remains the authority for detail reads and is intentionally absent
 * from this hot-path boundary.
 */
export const submissionReviewQueueSummaryDataSchemaV1 = z.object({
  packageId: packageIdSchemaV1.refine(
    (packageId) => packageId.length <= 128,
    'Review queue package ID exceeds the storage boundary',
  ),
  packageType: packageTypeSchemaV1,
  version: packageVersionSchema.max(256),
  displayName: packageTitleSchema,
}).superRefine(({ packageId, packageType }, context) => {
  if (!packageId.startsWith(`${packageType}:`)) {
    context.addIssue({
      code: 'custom',
      path: ['packageType'],
      message: 'Review queue package type must match the package ID namespace',
    });
  }
});

export const submissionReviewQueueSummaryEnvelopeSchemaV1 = createEnvelopeSchema(
  SubmissionReviewQueueSummarySchemaVersion,
  submissionReviewQueueSummaryDataSchemaV1,
);

export const submissionReviewQueueSummaryCodec = createVersionedEnvelopeCodec({
  schemaVersion: SubmissionReviewQueueSummarySchemaVersion,
  dataSchema: submissionReviewQueueSummaryDataSchemaV1,
  persistedSchema: submissionReviewQueueSummaryEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export type SubmissionReviewQueueSummaryDataV1 = z.infer<
  typeof submissionReviewQueueSummaryDataSchemaV1
>;

function normalizeInteger(value: number | string): number | string {
  if (typeof value === 'number') return value;
  if (!/^-?(?:0|[1-9]\d*)$/u.test(value)) return value;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : value;
}

function normalizeNullableInteger(
  value: number | string | null,
): number | string | null {
  return value === null ? null : normalizeInteger(value);
}

function normalizeRecursionDelay(
  value: boolean | number | string,
): boolean | number | string {
  if (typeof value === 'boolean') return value;
  const normalized = normalizeInteger(value);
  if (normalized === 0) return false;
  if (normalized === 1) return true;
  return normalized;
}

function normalizeWorldbook(entry: Extract<DraftEntryV1, {
  type: 'worldbook';
}>['content']['worldbook']): unknown {
  return {
    ...entry,
    insertion_order: normalizeInteger(entry.insertion_order),
    extensions: {
      ...entry.extensions,
      position: normalizeInteger(entry.extensions.position),
      display_index: normalizeInteger(entry.extensions.display_index),
      probability: normalizeInteger(entry.extensions.probability),
      depth: normalizeInteger(entry.extensions.depth),
      selectiveLogic: normalizeInteger(entry.extensions.selectiveLogic),
      group_weight: normalizeInteger(entry.extensions.group_weight),
      delay_until_recursion: normalizeRecursionDelay(entry.extensions.delay_until_recursion),
      scan_depth: normalizeNullableInteger(entry.extensions.scan_depth),
      role: normalizeInteger(entry.extensions.role),
      sticky: normalizeNullableInteger(entry.extensions.sticky),
      cooldown: normalizeNullableInteger(entry.extensions.cooldown),
      delay: normalizeNullableInteger(entry.extensions.delay),
    },
  };
}

function normalizeEntry(entry: DraftEntryV1): unknown {
  if (entry.type !== 'regex') {
    return {
      type: entry.type,
      content: {
        ...entry.content,
        worldbook: normalizeWorldbook(entry.content.worldbook),
        images: entry.content.images.map(({ comment, ...image }) => ({
          ...image,
          ...(comment === undefined || comment.length === 0 ? {} : { comment }),
        })),
      },
    };
  }
  return {
    type: entry.type,
    content: {
      ...entry.content,
      substituteRegex: normalizeInteger(entry.content.substituteRegex),
      minDepth: normalizeNullableInteger(entry.content.minDepth),
      maxDepth: normalizeNullableInteger(entry.content.maxDepth),
    },
  };
}


type SubmissionProjectionSourceV1 = z.infer<typeof submissionProjectionSourceSchemaV2>;

function packageIdentity(source: SubmissionProjectionSourceV1): unknown {
  const { draft } = source;
  if (source.packageType === 'dlc') {
    return {
      type: 'dlc',
      id: source.packageId,
      name: packageNameFromId(source.packageId),
      version: draft.data.version,
      displayName: draft.data.displayName,
    };
  }
  return {
    type: 'mod',
    id: source.packageId,
    name: packageNameFromId(source.packageId),
    version: draft.data.version,
    displayName: draft.data.displayName,
    publisherId: publisherIdFromModPackageId(source.packageId),
  };
}

export type SubmissionProjectionIssue = Readonly<{
  path: readonly PropertyKey[];
  message: string;
}>;

export type SubmissionContentProjection =
  | Readonly<{ success: true; data: SubmissionContentDataV2 }>
  | Readonly<{ success: false; issues: readonly SubmissionProjectionIssue[] }>;

export function projectAuthoringDraftToSubmissionContent(
  rawSource: z.input<typeof submissionProjectionSourceSchemaV2>,
): SubmissionContentProjection {
  const parsedSource = submissionProjectionSourceSchemaV2.safeParse(rawSource);
  if (!parsedSource.success) {
    return Object.freeze({
      success: false,
      issues: parsedSource.error.issues.map((issue) => Object.freeze({
        path: [...issue.path],
        message: issue.message,
      })),
    });
  }
  const source = parsedSource.data;
  const { data: draft } = source.draft;
  const candidate = {
    package: packageIdentity(source),
    summary: draft.summary,
    tags: [...draft.tags],
    dependencies: { ...draft.dependencies },
    conflicts: { ...draft.conflicts },
    openingPresets: draft.openingPresets,
    entries: Object.fromEntries(Object.entries(draft.entries).map(([entryId, entry]) => (
      [entryId, normalizeEntry(entry)]
    ))),
    ordering: {
      worldbookOrder: [...draft.ordering.worldbookOrder],
      regexOrder: [...draft.ordering.regexOrder],
      styleOrder: [...draft.ordering.styleOrder],
      openingPresetOrder: [...draft.ordering.openingPresetOrder],
    },
    readme: draft.readme,
    styles: { ...draft.styles },
    assets: Object.fromEntries(Object.entries(draft.assets).map(([assetId, asset]) => (
      [assetId, {
        label: asset.label,
        path: asset.path,
        blobId: asset.blobId,
        source: source.assetSources[assetId],
      }]
    ))),
  };
  const parsed = submissionContentDataSchemaV2.safeParse(candidate);
  if (parsed.success) {
    return Object.freeze({ success: true, data: parsed.data });
  }
  const issues: SubmissionProjectionIssue[] = parsed.error.issues.map((issue) => Object.freeze({
    path: [...issue.path], message: issue.message,
  }));
  // Object-level Zod refinements do not run after an invalid entry member.
  // Preserve the independently knowable dependency error in the all-findings projection.
  if (Object.keys(draft.entries).length > 0 && Object.keys(draft.dependencies).length === 0
    && !issues.some((issue) => issue.path[0] === 'dependencies')) {
    issues.push({ path: ['dependencies'], message: 'Runtime content must declare a dependency path' });
  }
  return Object.freeze({ success: false, issues: Object.freeze(issues) });
}

/**
 * Purely normalizes the authoring-friendly Draft into the strict immutable
 * submission shape. It never mutates the snapshot and reports every invalid
 * field so the ruleset can attach stable locators instead of failing fast.
 */
export function projectValidationSnapshotToSubmissionContent(
  snapshot: ValidationSnapshotDataV2,
): SubmissionContentProjection {
  return projectAuthoringDraftToSubmissionContent({
    packageId: snapshot.packageId,
    packageType: snapshot.packageType,
    baseReleaseId: snapshot.baseRelease?.releaseId ?? null,
    draft: snapshot.draft,
    assetSources: snapshot.assetSources,
  });
}

export type SubmissionContentDataV1 = z.infer<typeof submissionContentDataSchemaV1>;
