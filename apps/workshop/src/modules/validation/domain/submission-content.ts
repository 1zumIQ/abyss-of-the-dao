import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  assetIdSchema,
  assetPathSchemaV1,
  blobIdSchema,
  characterEntrySchemaV1,
  draftStylePathSchemaV1,
  entryIdSchema,
  labelSchema,
  normalizedTextSchema,
  packageIdentitySchemaV1,
  regexEntrySchemaV1,
  semverRangeSchema,
  worldbookEntrySchemaV1,
  type DraftEntryV1,
} from '@/modules/content/domain';

import {
  validationAssetSourceSchemaV1,
  type ValidationSnapshotDataV1,
} from './contracts';

export const SubmissionContentSchemaVersion = 1 as const;

const submissionEntrySchemaV1 = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('worldbook'),
    content: worldbookEntrySchemaV1,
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
  label: labelSchema,
  path: assetPathSchemaV1,
  blobId: blobIdSchema,
  source: validationAssetSourceSchemaV1,
});

export const submissionContentDataSchemaV1 = z.strictObject({
  package: packageIdentitySchemaV1,
  summary: labelSchema,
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
).strict();

export const submissionContentCodec = createVersionedEnvelopeCodec({
  schemaVersion: SubmissionContentSchemaVersion,
  dataSchema: submissionContentDataSchemaV1,
  persistedSchema: submissionContentEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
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

function normalizeWorldbook(entry: Extract<DraftEntryV1, {
  type: 'worldbook';
}>['content']): unknown {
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
  if (entry.type === 'worldbook') {
    return { type: entry.type, content: normalizeWorldbook(entry.content) };
  }
  if (entry.type === 'character') {
    return {
      type: entry.type,
      content: {
        ...entry.content,
        worldbook: normalizeWorldbook(entry.content.worldbook),
        ...(entry.content.portrait === null
          ? { portrait: undefined }
          : { portrait: entry.content.portrait }),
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

function packageIdentity(snapshot: ValidationSnapshotDataV1): unknown {
  const { draft } = snapshot;
  if (snapshot.packageType === 'dlc') {
    return {
      type: 'dlc',
      id: snapshot.packageId,
      name: snapshot.packageId.slice('dlc:'.length),
      version: draft.data.version,
      displayName: draft.data.displayName,
    };
  }
  const name = snapshot.packageId.slice('mod:'.length);
  return {
    type: 'mod',
    id: snapshot.packageId,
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

/**
 * Purely normalizes the authoring-friendly Draft into the strict immutable
 * submission shape. It never mutates the snapshot and reports every invalid
 * field so the ruleset can attach stable locators instead of failing fast.
 */
export function projectValidationSnapshotToSubmissionContent(
  snapshot: ValidationSnapshotDataV1,
): SubmissionContentProjection {
  const { data: draft } = snapshot.draft;
  const candidate = {
    package: packageIdentity(snapshot),
    summary: draft.summary,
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
        source: snapshot.assetSources[assetId],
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

export type SubmissionContentDataV1 = z.infer<typeof submissionContentDataSchemaV1>;
