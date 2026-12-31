import * as z from 'zod';

import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { sha256Schema, packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import { ruleVersionSchema } from '@daoyuan/rule-engine/engine';

import {
  releasePublicationIdSchema,
} from './release-publication';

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
  rulesetVersion: ruleVersionSchema,
  reportHash: sha256Schema,
  contentHash: sha256Schema,
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
});
