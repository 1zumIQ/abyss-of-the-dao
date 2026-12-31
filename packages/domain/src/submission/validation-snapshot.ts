import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';
import { workshopPackageTypeOf } from '@daoyuan/content/workshop-identity';

import { normalizedPrivateImageMetadataSchemaV1 } from '@daoyuan/domain/assets';
import { refineNormalizedImageBlobId } from '@daoyuan/domain/normalized-image';
import {
  assetIdSchema,
  sha256Schema,
  packageIdSchemaV1,
} from '@daoyuan/domain/mod-content/primitives';
import {
  authoringDraftCodec,
  authoringDraftEnvelopeSchemaV1,
  authoringDraftEnvelopeSchemaV2,
  authoringDraftEnvelopeSchemaV3,
  authoringDraftReaderSchemaV3,
  authoringDraftReaderSchemaV4,
  legacyAuthoringDraftCodecV3,
} from '@daoyuan/domain/mod-content/draft';
import { packageTypeSchemaV1, packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import {
  trustedCatalogSnapshotEnvelopeSchema,
  trustedCatalogSnapshotEnvelopeSchemaV1,
} from '@daoyuan/domain/resolution/contracts';

import { packageReleaseEnvironmentSchema } from '@daoyuan/domain/mod-content/release-identity';

import { readLegacyEntryContentRecord } from './legacy-entry-content-storage';

/** Frozen input of one submission validation: the Draft, its asset evidence and the trusted catalog. */
export const ValidationSnapshotSchemaVersion = 4 as const;

const normalizedImageMetadataShape = normalizedPrivateImageMetadataSchemaV1.shape;

const privateAssetSourceSchemaV1 = z.strictObject({
  kind: z.literal('draft_private'),
  environment: packageReleaseEnvironmentSchema,
  privateObjectId: z.uuidv7(),
  ...normalizedImageMetadataShape,
});

const inheritedAssetSourceSchemaV1 = z.strictObject({
  kind: z.literal('inherited_release'),
  environment: packageReleaseEnvironmentSchema,
  releaseId: z.uuidv7(),
  assetId: assetIdSchema,
  ...normalizedImageMetadataShape,
});

export const validationAssetSourceSchemaV1 = z.discriminatedUnion('kind', [
  privateAssetSourceSchemaV1,
  inheritedAssetSourceSchemaV1,
]).superRefine(refineNormalizedImageBlobId);

/**
 * The unrefined envelope body, exported so callers that read a subset of the
 * snapshot can select those fields from the same schema instead of restating
 * their shapes.
 */
export const validationSnapshotDataSchemaV1Base = z.object({
  packageRecordId: z.uuidv7(),
  packageId: packageIdSchemaV1,
  packageType: packageTypeSchemaV1,
  workItemId: z.uuidv7(),
  draftId: z.uuidv7(),
  revision: z.number().int().nonnegative().safe(),
  sourceDraftHash: sha256Schema,
  baseRelease: z.strictObject({
    releaseId: z.uuidv7(),
    version: packageVersionSchema,
  }).nullable(),
  draft: authoringDraftEnvelopeSchemaV1,
  assetSources: z.record(assetIdSchema, validationAssetSourceSchemaV1),
  catalogHash: sha256Schema,
  trustedCatalog: trustedCatalogSnapshotEnvelopeSchemaV1,
});
const validationSnapshotDataSchemaV2Base = z.object({ ...validationSnapshotDataSchemaV1Base.shape, draft: authoringDraftEnvelopeSchemaV2 });
/**
 * Snapshot v3 freezes Draft v3 and may freeze the catalog v2 that can list
 * script releases. Every snapshot keeps the exact catalog envelope its
 * `catalogHash` identifies, so v3 admits either catalog version.
 */
const validationSnapshotDataSchemaV3Base = z.object({
  ...validationSnapshotDataSchemaV1Base.shape,
  draft: authoringDraftEnvelopeSchemaV3,
  trustedCatalog: trustedCatalogSnapshotEnvelopeSchema,
});
/**
 * The current stored snapshot, Snapshot v4. It freezes Draft v4, whose
 * Regex/script entries are resource references, the frozen evidence of the
 * resources validation read; that Draft reads as the current Draft.
 */
const storedValidationSnapshotDataSchemaBase = z.object({
  ...validationSnapshotDataSchemaV3Base.shape,
  draft: authoringDraftReaderSchemaV4,
});
/**
 * A materialized snapshot: the stored snapshot with every resource reference
 * replaced by its native body. Validation rules read this form; it is never
 * stored.
 */
const validationSnapshotDataSchemaBase = z.object({
  ...validationSnapshotDataSchemaV3Base.shape,
  draft: authoringDraftReaderSchemaV3,
});
type AnyValidationSnapshotData =
  | z.infer<typeof validationSnapshotDataSchemaV1Base>
  | z.infer<typeof validationSnapshotDataSchemaV2Base>
  | z.infer<typeof validationSnapshotDataSchemaV3Base>
  | z.infer<typeof storedValidationSnapshotDataSchemaBase>
  | z.infer<typeof validationSnapshotDataSchemaBase>;
function refineValidationSnapshotDataSchemaV1(snapshot: AnyValidationSnapshotData, context: z.RefinementCtx): void {
  if (workshopPackageTypeOf(snapshot.packageId) !== snapshot.packageType) {
    context.addIssue({
      code: 'custom',
      path: ['packageType'],
      message: 'Package type must match the frozen package ID namespace',
    });
  }

  const draftAssetIds = Object.keys(snapshot.draft.data.assets);
  const sourceAssetIds = Object.keys(snapshot.assetSources);
  const draftAssetIdSet = new Set(draftAssetIds);
  if (
    draftAssetIds.length !== sourceAssetIds.length
    || sourceAssetIds.some((assetId) => !draftAssetIdSet.has(assetId))
  ) {
    context.addIssue({
      code: 'custom',
      path: ['assetSources'],
      message: 'Frozen asset sources must exactly cover the Draft asset mapping',
    });
  }

  for (const [assetId, asset] of Object.entries(snapshot.draft.data.assets)) {
    const source = snapshot.assetSources[assetId];
    if (!source) continue;
    if (source.blobId !== asset.blobId || source.kind !== asset.source.kind) {
      context.addIssue({
        code: 'custom',
        path: ['assetSources', assetId],
        message: 'Frozen asset source must match the Draft source binding',
      });
    }
    if (
      source.kind === 'draft_private'
      && asset.source.kind === 'draft_private'
      && source.privateObjectId !== asset.source.privateObjectId
    ) {
      context.addIssue({
        code: 'custom',
        path: ['assetSources', assetId, 'privateObjectId'],
        message: 'Frozen private object must match the Draft source binding',
      });
    }
    if (
      source.kind === 'inherited_release'
      && asset.source.kind === 'inherited_release'
      && (
        source.releaseId !== asset.source.releaseId
        || source.assetId !== asset.source.assetId
        || source.assetId !== assetId
      )
    ) {
      context.addIssue({
        code: 'custom',
        path: ['assetSources', assetId],
        message: 'Frozen inherited release evidence must match the Draft source binding',
      });
    }
    if (
      source.kind === 'inherited_release'
      && (
        snapshot.baseRelease === null
        || source.releaseId !== snapshot.baseRelease.releaseId
      )
    ) {
      context.addIssue({
        code: 'custom',
        path: ['assetSources', assetId, 'releaseId'],
        message: 'Inherited asset evidence must come from the Draft base release',
      });
    }
  }
}
const validationSnapshotDataSchemaV1 = validationSnapshotDataSchemaV1Base.superRefine(refineValidationSnapshotDataSchemaV1);
const validationSnapshotDataSchemaV2 = validationSnapshotDataSchemaV2Base.superRefine(refineValidationSnapshotDataSchemaV1);
const validationSnapshotDataSchemaV3Persisted = validationSnapshotDataSchemaV3Base.superRefine(refineValidationSnapshotDataSchemaV1);
/** The materialized snapshot that validation rules read. */
export const validationSnapshotDataSchemaV3 = validationSnapshotDataSchemaBase.superRefine(refineValidationSnapshotDataSchemaV1);
export const storedValidationSnapshotDataSchema = storedValidationSnapshotDataSchemaBase
  .superRefine(refineValidationSnapshotDataSchemaV1)
  .superRefine(refineInheritedEntryContentSources);
/**
 * The writer's view of the current stored snapshot. Its Draft and trusted
 * catalog are current values their owners already parsed, so only the composed
 * fields and the bindings between them are checked.
 */
export const composedValidationSnapshotDataSchema = z.object({
  ...storedValidationSnapshotDataSchemaBase.shape,
  draft: z.custom<StoredValidationSnapshotData['draft']>(),
  trustedCatalog: z.custom<StoredValidationSnapshotData['trustedCatalog']>(),
})
  .superRefine(refineValidationSnapshotDataSchemaV1)
  .superRefine(refineInheritedEntryContentSources);

/** Inherited resources come from the Draft base release, as inherited assets do. */
function refineInheritedEntryContentSources(
  snapshot: z.infer<typeof storedValidationSnapshotDataSchemaBase>,
  context: z.RefinementCtx,
): void {
  for (const [entryId, entry] of Object.entries(snapshot.draft.data.entries)) {
    if (!('source' in entry) || entry.source.kind !== 'inherited_release') continue;
    if (snapshot.baseRelease === null || entry.source.releaseId !== snapshot.baseRelease.releaseId) {
      context.addIssue({
        code: 'custom',
        path: ['draft', 'data', 'entries', entryId, 'source', 'releaseId'],
        message: 'Inherited entry content must come from the Draft base release',
      });
    }
  }
}

const validationSnapshotEnvelopeSchemaV1 = createEnvelopeSchema(
  1,
  validationSnapshotDataSchemaV1,
);

const validationSnapshotEnvelopeSchemaV2 = createEnvelopeSchema(2, validationSnapshotDataSchemaV2);

const validationSnapshotEnvelopeSchemaV3 = createEnvelopeSchema(3, validationSnapshotDataSchemaV3Persisted);

const validationSnapshotEnvelopeSchemaV4 = createEnvelopeSchema(4, storedValidationSnapshotDataSchema);

/**
 * The shipped v1–v3 reader, which decodes to the materialized snapshot. Only
 * the maintenance backfill and historical reconstruction use it.
 */
export const legacyValidationSnapshotCodecV3 = createVersionedEnvelopeCodec({
  schemaVersion: 3,
  dataSchema: validationSnapshotDataSchemaV3,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    createEnvelopeSchema(3, validationSnapshotDataSchemaV3),
    validationSnapshotEnvelopeSchemaV1,
    validationSnapshotEnvelopeSchemaV2,
  ]),
  migrate: (persisted) => ({ ...persisted.data, draft: legacyAuthoringDraftCodecV3.decode(persisted.data.draft) }),
});

/**
 * Reads v1–v4. A shipped snapshot whose Draft holds no Regex/script entries
 * reads as current; one that does fails closed until its bodies are moved to
 * resources, after which its marked storage form reads as references.
 */
export const validationSnapshotCodec = createVersionedEnvelopeCodec({
  schemaVersion: ValidationSnapshotSchemaVersion,
  dataSchema: storedValidationSnapshotDataSchema,
  persistedSchema: z.preprocess(
    // Only historical Drafts had inline bodies eligible for the marker backfill.
    (stored) => typeof stored === 'object' && stored !== null
      && 'schemaVersion' in stored && stored.schemaVersion === ValidationSnapshotSchemaVersion
      ? stored
      : readLegacyEntryContentRecord('validation_snapshot', stored),
    z.discriminatedUnion('schemaVersion', [
      validationSnapshotEnvelopeSchemaV4,
      validationSnapshotEnvelopeSchemaV1,
      validationSnapshotEnvelopeSchemaV2,
      validationSnapshotEnvelopeSchemaV3,
    ]),
  ),
  migrate: (persisted) => ({ ...persisted.data, draft: authoringDraftCodec.decode(persisted.data.draft) }),
});

export type ValidationAssetSourceV1 = z.infer<typeof validationAssetSourceSchemaV1>;
/** The materialized snapshot that validation rules read. */
export type ValidationSnapshotDataV3 = z.infer<typeof validationSnapshotDataSchemaV3>;
/** The stored current snapshot, with Regex/script resource references. */
export type StoredValidationSnapshotData = z.infer<typeof storedValidationSnapshotDataSchema>;
