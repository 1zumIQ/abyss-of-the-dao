import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  packageVersionSchema,
  sha256Schema,
} from '@/modules/content/domain';
import {
  validationRulesetVersionSchema,
} from '@/modules/validation/domain';

import {
  publicationPackageIdSchema,
} from './shared';
import {
  releasePublicationIdSchema,
} from './release-publication';

export const ReleasePublicationInputSchemaVersion = 1 as const;

/**
 * Immutable approval handoff accepted by publication. Review constructs this
 * value, while publication alone owns its persisted wire contract.
 */
export const releasePublicationInputDataSchemaV1 = z.object({
  releasePublicationId: releasePublicationIdSchema,
  approvalDecisionId: z.uuidv7(),
  submissionId: z.uuidv7(),
  packageRecordId: z.uuidv7(),
  workItemId: z.uuidv7(),
  snapshotId: z.uuidv7(),
  snapshotHash: sha256Schema,
  validationRunId: z.uuidv7(),
  rulesetVersion: validationRulesetVersionSchema,
  rulesetManifestHash: sha256Schema,
  reportHash: sha256Schema,
  contentHash: sha256Schema,
  packageId: publicationPackageIdSchema,
  version: packageVersionSchema,
});

export const releasePublicationInputEnvelopeSchemaV1 = createEnvelopeSchema(
  ReleasePublicationInputSchemaVersion,
  releasePublicationInputDataSchemaV1,
);

export const releasePublicationInputCodec = createVersionedEnvelopeCodec({
  schemaVersion: ReleasePublicationInputSchemaVersion,
  dataSchema: releasePublicationInputDataSchemaV1,
  persistedSchema: releasePublicationInputEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export type ReleasePublicationInputDataV1 = z.infer<
  typeof releasePublicationInputDataSchemaV1
>;
