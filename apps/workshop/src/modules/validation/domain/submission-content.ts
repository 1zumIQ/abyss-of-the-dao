import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  assetIdSchema,
  assetPathSchemaV1,
  authoringDraftEnvelopeSchemaV1,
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
  packageTypeSchemaV1,
  packageVersionSchema,
  regexEntrySchemaV1,
  semverRangeSchema,
  workshopPackageTagsSchema,
  worldbookEntitySchemaV1,
  type DraftEntryV1,
} from '@/modules/content/domain';

import {
  validationAssetSourceSchemaV1,
  type ValidationSnapshotDataV1,
} from './contracts';

export const SubmissionContentSchemaVersion = 1 as const;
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
export const submissionProjectionSourceSchemaV1 = z.strictObject({
  packageId: packageIdSchemaV1,
  packageType: z.enum(['dlc', 'mod']),
  baseReleaseId: z.uuidv7().nullable(),
  draft: authoringDraftEnvelopeSchemaV1,
  assetSources: z.record(assetIdSchema, validationAssetSourceSchemaV1),
}).superRefine((source, context) => {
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
});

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
  SubmissionContentSchemaVersion,
  submissionContentDataSchemaV1,
);

export const submissionContentCodec = createVersionedEnvelopeCodec({
  schemaVersion: SubmissionContentSchemaVersion,
  dataSchema: submissionContentDataSchemaV1,
  persistedSchema: submissionContentEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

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

type SubmissionProjectionSourceV1 = z.infer<typeof submissionProjectionSourceSchemaV1>;

function packageIdentity(source: SubmissionProjectionSourceV1): unknown {
  const { draft } = source;
  if (source.packageType === 'dlc') {
    return {
      type: 'dlc',
      id: source.packageId,
      name: source.packageId.slice('dlc:'.length),
      version: draft.data.version,
      displayName: draft.data.displayName,
    };
  }
  const name = source.packageId.slice('mod:'.length);
  return {
    type: 'mod',
    id: source.packageId,
    name,
    version: draft.data.version,
    displayName: draft.data.displayName,
    publisherId: name.split('.', 1)[0],
  };
}

export type SubmissionProjectionIssue = Readonly<{
  path: readonly PropertyKey[];
  message: string;
}>;

export type SubmissionContentProjection =
  | Readonly<{ success: true; data: SubmissionContentDataV1 }>
  | Readonly<{ success: false; issues: readonly SubmissionProjectionIssue[] }>;

export function projectAuthoringDraftToSubmissionContent(
  rawSource: z.input<typeof submissionProjectionSourceSchemaV1>,
): SubmissionContentProjection {
  const parsedSource = submissionProjectionSourceSchemaV1.safeParse(rawSource);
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
    entries: Object.fromEntries(Object.entries(draft.entries).map(([entryId, entry]) => (
      [entryId, normalizeEntry(entry)]
    ))),
    ordering: {
      worldbookOrder: [...draft.ordering.worldbookOrder],
      regexOrder: [...draft.ordering.regexOrder],
      styleOrder: [...draft.ordering.styleOrder],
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
  const parsed = submissionContentDataSchemaV1.safeParse(candidate);
  if (parsed.success) {
    return Object.freeze({ success: true, data: parsed.data });
  }
  return Object.freeze({
    success: false,
    issues: parsed.error.issues.map((issue) => Object.freeze({
      path: [...issue.path],
      message: issue.message,
    })),
  });
}

/**
 * Purely normalizes the authoring-friendly Draft into the strict immutable
 * submission shape. It never mutates the snapshot and reports every invalid
 * field so the ruleset can attach stable locators instead of failing fast.
 */
export function projectValidationSnapshotToSubmissionContent(
  snapshot: ValidationSnapshotDataV1,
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
