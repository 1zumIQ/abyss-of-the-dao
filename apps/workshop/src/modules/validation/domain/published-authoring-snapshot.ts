import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  packageIdSchemaV1,
  packageReleaseEnvironmentSchema,
  packageReleaseIdSchema,
  packageVersionSchema,
  sha256Schema,
} from '@/modules/content/domain';

import { submissionContentEnvelopeSchemaV1 } from './submission-content';

export const PackageReleaseAuthoringSnapshotSchemaVersion = 1 as const;

/**
 * Versioned, immutable validated authoring source consumed by Publication and
 * later validation runs. ReleasePublication workflow identity remains owned by
 * Publication; this contract owns only released package content.
 */
export const packageReleaseAuthoringSnapshotDataSchemaV1 = z.object({
  releaseId: packageReleaseIdSchema,
  packageRecordId: z.uuidv7(),
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  sourceSubmissionId: z.uuidv7(),
  sourceContentHash: sha256Schema,
  environment: packageReleaseEnvironmentSchema,
  content: submissionContentEnvelopeSchemaV1,
}).superRefine((snapshot, context) => {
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
});

export const packageReleaseAuthoringSnapshotEnvelopeSchemaV1 = createEnvelopeSchema(
  PackageReleaseAuthoringSnapshotSchemaVersion,
  packageReleaseAuthoringSnapshotDataSchemaV1,
);

export const packageReleaseAuthoringSnapshotCodec = createVersionedEnvelopeCodec({
  schemaVersion: PackageReleaseAuthoringSnapshotSchemaVersion,
  dataSchema: packageReleaseAuthoringSnapshotDataSchemaV1,
  persistedSchema: packageReleaseAuthoringSnapshotEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export type PackageReleaseAuthoringSnapshotDataV1 = z.infer<
  typeof packageReleaseAuthoringSnapshotDataSchemaV1
>;
