import {
  createEnvelopeSchema,
  createSingleVersionEnvelopeCodec,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import { openingPresetContentMapSchema } from '@daoyuan/domain/opening/contracts';

import {
  assetIdSchema,
  assetPathSchemaV1,
  authoringDraftEnvelopeSchemaV1,
  authoringDraftCodec,
  blobIdSchema,
  characterEntrySchemaV1,
  draftStylePathSchemaV1,
  displayLabelSchema,
  entryIdSchema,
  labelSchema,
  normalizedTextSchema,
  packageIdSchemaV1,
  packageIdentitySchemaV1,
  packageSummarySchema,
  packageTitleSchema,
  packageNameFromId,
  packageTypeSchemaV1,
  packageVersionSchema,
  publisherIdFromModPackageId,
  regexEntrySchemaV1,
  scriptEntrySchemaV1,
  semverRangeSchema,
  worldbookEntitySchemaV1,
  type DraftEntryV3,
} from '@daoyuan/domain/mod-content';
import {
  workshopPackageTagsSchema,
} from '@daoyuan/domain/dymod/package-tags';

import {
  validationAssetSourceSchemaV1,
  type ValidationSnapshotDataV3,
} from './validation-snapshot';

const SubmissionContentSchemaVersion = 3 as const;
const SubmissionReviewQueueSummarySchemaVersion = 1 as const;
export const MAX_SUBMISSION_REVIEW_QUEUE_SUMMARY_BYTES = 1_024;

const submissionWorldbookEntrySchemaV1 = z.strictObject({
  type: z.literal('worldbook'),
  content: worldbookEntitySchemaV1,
});
const submissionCharacterEntrySchemaV1 = z.strictObject({
  type: z.literal('character'),
  content: characterEntrySchemaV1,
});
const submissionRegexEntrySchemaV1 = z.strictObject({
  type: z.literal('regex'),
  content: regexEntrySchemaV1,
});

/** Shipped SubmissionContent v1/v2 entry union; it never contains scripts. */
const submissionEntrySchemaV1 = z.discriminatedUnion('type', [
  submissionWorldbookEntrySchemaV1,
  submissionCharacterEntrySchemaV1,
  submissionRegexEntrySchemaV1,
]);

const submissionEntrySchemaV3 = z.discriminatedUnion('type', [
  submissionWorldbookEntrySchemaV1,
  submissionCharacterEntrySchemaV1,
  submissionRegexEntrySchemaV1,
  z.strictObject({
    type: z.literal('script'),
    content: scriptEntrySchemaV1,
  }),
]);

const submissionAssetSchemaV1 = z.strictObject({
  label: displayLabelSchema,
  path: assetPathSchemaV1,
  blobId: blobIdSchema,
  source: validationAssetSourceSchemaV1,
});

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
const submissionProjectionSourceSchemaV2 = submissionProjectionSourceBaseSchemaV2.superRefine(refineSubmissionProjectionSource);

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

type SubmissionContentRefinementInput = Readonly<{
  dependencies: Readonly<Record<string, string>>;
  entries: Readonly<Record<string, unknown>>;
  openingPresets: Readonly<Record<string, unknown>>;
  ordering: Readonly<{ openingPresetOrder: readonly string[] }>;
}>;

function refineSubmissionRuntimeContent(content: SubmissionContentRefinementInput, context: z.RefinementCtx): void {
  const presets = Object.keys(content.openingPresets);
  if (Object.keys(content.entries).length + presets.length === 0) context.addIssue({ code: 'custom', path: ['openingPresets'], message: 'A submission must contain runtime content or an opening preset' });
  if (Object.keys(content.entries).length > 0 && Object.keys(content.dependencies).length === 0) context.addIssue({ code: 'custom', path: ['dependencies'], message: 'Runtime content must declare a dependency path' });
  const order = content.ordering.openingPresetOrder;
  if (order.length !== presets.length || new Set(order).size !== order.length || order.some((id) => !Object.hasOwn(content.openingPresets, id))) context.addIssue({ code: 'custom', path: ['ordering', 'openingPresetOrder'], message: 'Opening preset ordering must be an exact permutation' });
}

export const submissionContentDataSchemaV2 = submissionContentDataSchemaV1.extend({
  dependencies: z.record(labelSchema, semverRangeSchema),
  entries: z.record(entryIdSchema, submissionEntrySchemaV1),
  openingPresets: openingPresetContentMapSchema,
  ordering: submissionContentDataSchemaV1.shape.ordering.extend({ openingPresetOrder: z.array(entryIdSchema) }),
}).superRefine(refineSubmissionRuntimeContent);
export const submissionContentEnvelopeSchemaV2 = createEnvelopeSchema(2, submissionContentDataSchemaV2);

/** SubmissionContent v3 adds script entries and their independent order. */
export const submissionContentDataSchemaV3 = submissionContentDataSchemaV1.extend({
  dependencies: z.record(labelSchema, semverRangeSchema),
  entries: z.record(entryIdSchema, submissionEntrySchemaV3),
  openingPresets: openingPresetContentMapSchema,
  ordering: submissionContentDataSchemaV1.shape.ordering.extend({
    openingPresetOrder: z.array(entryIdSchema),
    scriptOrder: z.array(entryIdSchema),
  }),
}).superRefine(refineSubmissionRuntimeContent);
export const submissionContentEnvelopeSchemaV3 = createEnvelopeSchema(3, submissionContentDataSchemaV3);
export type SubmissionContentDataV1 = z.infer<typeof submissionContentDataSchemaV1>;
function migrateSubmissionContentV1(data: SubmissionContentDataV1): SubmissionContentDataV2 {
  return { ...data, openingPresets: {}, ordering: { ...data.ordering, openingPresetOrder: [] } };
}
function migrateSubmissionContentV2(data: SubmissionContentDataV2): SubmissionContentDataV3 {
  return { ...data, ordering: { ...data.ordering, scriptOrder: [] } };
}
export const submissionContentCodec = createVersionedEnvelopeCodec({
  schemaVersion: SubmissionContentSchemaVersion,
  dataSchema: submissionContentDataSchemaV3,
  persistedSchema: z.union([
    submissionContentEnvelopeSchemaV1,
    submissionContentEnvelopeSchemaV2,
    submissionContentEnvelopeSchemaV3,
  ]),
  migrate: (persisted) => {
    if (persisted.schemaVersion === 3) return persisted.data;
    return migrateSubmissionContentV2(persisted.schemaVersion === 1
      ? migrateSubmissionContentV1(persisted.data)
      : persisted.data);
  },
});
export type SubmissionContentDataV2 = z.infer<typeof submissionContentDataSchemaV2>;
export type SubmissionContentDataV3 = z.infer<typeof submissionContentDataSchemaV3>;
/**
 * Bounded immutable projection used by review queue pages. Full submission
 * content remains the authority for detail reads and is intentionally absent
 * from this hot-path boundary.
 */
const submissionReviewQueueSummaryDataSchemaV1 = z.object({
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

export const submissionReviewQueueSummaryCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: SubmissionReviewQueueSummarySchemaVersion,
  dataSchema: submissionReviewQueueSummaryDataSchemaV1,
});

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

function normalizeWorldbook(entry: Extract<DraftEntryV3, {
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

function normalizeEntry(entry: DraftEntryV3): unknown {
  if (entry.type === 'script') return entry;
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

type SubmissionContentProjection =
  | Readonly<{ success: true; data: SubmissionContentDataV3 }>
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
      scriptOrder: [...draft.ordering.scriptOrder],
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
  const parsed = submissionContentDataSchemaV3.safeParse(candidate);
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
  snapshot: ValidationSnapshotDataV3,
): SubmissionContentProjection {
  return projectAuthoringDraftToSubmissionContent({
    packageId: snapshot.packageId,
    packageType: snapshot.packageType,
    baseReleaseId: snapshot.baseRelease?.releaseId ?? null,
    draft: snapshot.draft,
    assetSources: snapshot.assetSources,
  });
}

