import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import {
  packageReleaseEnvironmentSchema,
  packageReleaseIdSchema,
} from '@daoyuan/domain/mod-content/release-identity';
import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { sha256Schema, packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';

import {
  legacySubmissionContentCodecV3,
  submissionContentCodec,
  submissionContentEnvelopeSchemaV1,
  submissionContentEnvelopeSchemaV2,
  submissionContentEnvelopeSchemaV3,
  submissionContentEnvelopeSchemaV4,
  submissionContentReaderSchemaV3,
  submissionContentReaderSchemaV4,
} from './content';
import { readLegacyEntryContentRecord } from './legacy-entry-content-storage';

const PackageReleaseAuthoringSnapshotSchemaVersion = 4 as const;

/**
 * Versioned, immutable validated authoring source consumed by Publication and
 * later validation runs. ReleasePublication workflow identity remains owned by
 * Publication; this contract owns only released package content.
 */
const packageReleaseAuthoringSnapshotDataSchemaV1Base = z.object({
  releaseId: packageReleaseIdSchema,
  packageRecordId: z.uuidv7(),
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  sourceSubmissionId: z.uuidv7(),
  sourceContentHash: sha256Schema,
  environment: packageReleaseEnvironmentSchema,
  content: submissionContentEnvelopeSchemaV1,
});
const packageReleaseAuthoringSnapshotDataSchemaV2Base = z.object({ ...packageReleaseAuthoringSnapshotDataSchemaV1Base.shape, content: submissionContentEnvelopeSchemaV2 });
const packageReleaseAuthoringSnapshotDataSchemaV3Base = z.object({ ...packageReleaseAuthoringSnapshotDataSchemaV1Base.shape, content: submissionContentEnvelopeSchemaV3 });
/** Snapshot v4 holds SubmissionContent v4, whose Regex/script entries are references. */
const packageReleaseAuthoringSnapshotDataSchemaV4Base = z.object({ ...packageReleaseAuthoringSnapshotDataSchemaV1Base.shape, content: submissionContentEnvelopeSchemaV4 });
/** The current snapshot holds the current content its v1–v4 content decodes to; its own v4 content reads as current. */
const packageReleaseAuthoringSnapshotDataSchemaBase = z.object({ ...packageReleaseAuthoringSnapshotDataSchemaV1Base.shape, content: submissionContentReaderSchemaV4 });
type AnyPackageReleaseAuthoringSnapshotData =
  | z.infer<typeof packageReleaseAuthoringSnapshotDataSchemaV1Base>
  | z.infer<typeof packageReleaseAuthoringSnapshotDataSchemaV2Base>
  | z.infer<typeof packageReleaseAuthoringSnapshotDataSchemaV3Base>
  | z.infer<typeof packageReleaseAuthoringSnapshotDataSchemaV4Base>
  | z.infer<typeof packageReleaseAuthoringSnapshotDataSchemaBase>;
function refinePackageReleaseAuthoringSnapshotDataSchemaV1(snapshot: AnyPackageReleaseAuthoringSnapshotData, context: z.RefinementCtx): void {
  if (
    snapshot.content.data.package.id !== snapshot.packageId
    || snapshot.content.data.package.version !== snapshot.version
  ) {
    context.addIssue({
      code: 'custom',
      path: ['content', 'data', 'package'],
      message: 'Release authoring content must match its PackageRelease identity',
    });
  }
  for (const [assetId, asset] of Object.entries(snapshot.content.data.assets)) {
    if (
      asset.source.kind !== 'inherited_release'
      || asset.source.releaseId !== snapshot.releaseId
      || asset.source.assetId !== assetId
      || asset.source.blobId !== asset.blobId
    ) {
      context.addIssue({
        code: 'custom',
        path: ['content', 'data', 'assets', assetId, 'source'],
        message: 'Published authoring assets must inherit from this exact PackageRelease',
      });
      continue;
    }
    if (asset.source.environment !== snapshot.environment) {
      context.addIssue({
        code: 'custom',
        path: ['content', 'data', 'assets', assetId, 'source', 'environment'],
        message: 'Published authoring asset environment must match its PackageRelease',
      });
    }
  }
}
const packageReleaseAuthoringSnapshotDataSchemaV1 = packageReleaseAuthoringSnapshotDataSchemaV1Base.superRefine(refinePackageReleaseAuthoringSnapshotDataSchemaV1);
const packageReleaseAuthoringSnapshotDataSchemaV2 = packageReleaseAuthoringSnapshotDataSchemaV2Base.superRefine(refinePackageReleaseAuthoringSnapshotDataSchemaV1);
const packageReleaseAuthoringSnapshotDataSchemaV3Persisted = packageReleaseAuthoringSnapshotDataSchemaV3Base.superRefine(refinePackageReleaseAuthoringSnapshotDataSchemaV1);
const packageReleaseAuthoringSnapshotDataSchemaV4Persisted = packageReleaseAuthoringSnapshotDataSchemaV4Base
  .superRefine(refinePackageReleaseAuthoringSnapshotDataSchemaV1)
  .superRefine(refineReleasedEntryContentSources);
export const packageReleaseAuthoringSnapshotDataSchemaV3 = packageReleaseAuthoringSnapshotDataSchemaBase
  .superRefine(refinePackageReleaseAuthoringSnapshotDataSchemaV1)
  .superRefine(refineReleasedEntryContentSources);

/** Released resources are retained by this exact PackageRelease, as its assets are. */
function refineReleasedEntryContentSources(
  snapshot: z.infer<typeof packageReleaseAuthoringSnapshotDataSchemaV4Base> | z.infer<typeof packageReleaseAuthoringSnapshotDataSchemaBase>,
  context: z.RefinementCtx,
): void {
  for (const [entryId, entry] of Object.entries(snapshot.content.data.entries)) {
    if (!('source' in entry)) continue;
    if (entry.source.kind !== 'inherited_release' || entry.source.releaseId !== snapshot.releaseId) {
      context.addIssue({
        code: 'custom',
        path: ['content', 'data', 'entries', entryId, 'source'],
        message: 'Published authoring entry content must be retained by this exact PackageRelease',
      });
    }
  }
}

export const packageReleaseAuthoringSnapshotEnvelopeSchemaV1 = createEnvelopeSchema(
  1,
  packageReleaseAuthoringSnapshotDataSchemaV1,
);

export const packageReleaseAuthoringSnapshotEnvelopeSchemaV2 = createEnvelopeSchema(2, packageReleaseAuthoringSnapshotDataSchemaV2);

export const packageReleaseAuthoringSnapshotEnvelopeSchemaV3 = createEnvelopeSchema(3, packageReleaseAuthoringSnapshotDataSchemaV3Persisted);

export const packageReleaseAuthoringSnapshotEnvelopeSchemaV4 = createEnvelopeSchema(4, packageReleaseAuthoringSnapshotDataSchemaV4Persisted);

/** The materialized v3 snapshot shape of the shipped v1–v3 reader. */
const legacyPackageReleaseAuthoringSnapshotDataSchemaV3 = z.object({
  ...packageReleaseAuthoringSnapshotDataSchemaV1Base.shape,
  content: submissionContentReaderSchemaV3,
}).superRefine(refinePackageReleaseAuthoringSnapshotDataSchemaV1);

/**
 * The shipped v1–v3 reader, which decodes to materialized content. Only the
 * maintenance backfill and historical reconstruction use it.
 */
export const legacyPackageReleaseAuthoringSnapshotCodecV3 = createVersionedEnvelopeCodec({
  schemaVersion: 3,
  dataSchema: legacyPackageReleaseAuthoringSnapshotDataSchemaV3,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    createEnvelopeSchema(3, legacyPackageReleaseAuthoringSnapshotDataSchemaV3),
    packageReleaseAuthoringSnapshotEnvelopeSchemaV1,
    packageReleaseAuthoringSnapshotEnvelopeSchemaV2,
  ]),
  migrate: (persisted) => ({ ...persisted.data, content: legacySubmissionContentCodecV3.decode(persisted.data.content) }),
});

export const packageReleaseAuthoringSnapshotCodec = createVersionedEnvelopeCodec({
  schemaVersion: PackageReleaseAuthoringSnapshotSchemaVersion,
  dataSchema: packageReleaseAuthoringSnapshotDataSchemaV3,
  // A marked shipped snapshot reads as inherited references to the resources
  // that hold its moved Regex/script bodies.
  persistedSchema: z.preprocess(
    (stored) => readLegacyEntryContentRecord('release_authoring_snapshot', stored),
    z.discriminatedUnion('schemaVersion', [
      createEnvelopeSchema(4, packageReleaseAuthoringSnapshotDataSchemaV3),
      packageReleaseAuthoringSnapshotEnvelopeSchemaV1,
      packageReleaseAuthoringSnapshotEnvelopeSchemaV2,
      packageReleaseAuthoringSnapshotEnvelopeSchemaV3,
    ]),
  ),
  migrate: (persisted) => ({ ...persisted.data, content: submissionContentCodec.decode(persisted.data.content) }),
});

export type PackageReleaseAuthoringSnapshotDataV3 = z.infer<typeof packageReleaseAuthoringSnapshotDataSchemaV3>;
