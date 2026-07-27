import 'server-only';

import {
  publicationExecutionFenceSchemaV1,
  publicationFailureDataSchemaV1,
  packageReleaseAuthoringSnapshotDataSchemaV1,
  privateStoreIdentityForEnvironment,
  publicationObjectLedgerDataSchemaV2,
  publicationWorkflowRecoveredRegistryResultSchema,
  publicationWorkflowFailureRecordSchemaV2,
  publicationWorkflowPublishRegistryResultSchema,
} from '@/modules/publication/domain';

import {
  decodePersistedPublicationBuild,
  publicationCanonicalIdentity,
} from './canonical';
import { classifyPublicationFailure } from './errors';
import { projectPackageRelease } from './release-projector';

/** Publication-owned parsing and projection used by Registry publication. */
export const workshopRegistryPublicationBusinessPort = Object.freeze({
  parseExecutionFence(input: unknown) {
    return publicationExecutionFenceSchemaV1.parse(input);
  },
  parseFailure(input: unknown) {
    return publicationFailureDataSchemaV1.parse(input);
  },
  parseRecoveredRegistryResult(input: unknown) {
    return publicationWorkflowRecoveredRegistryResultSchema.parse(input);
  },
  parseFailureRecord(input: unknown) {
    return publicationWorkflowFailureRecordSchemaV2.parse(input);
  },
  parsePublishRegistryResult(input: unknown) {
    return publicationWorkflowPublishRegistryResultSchema.parse(input);
  },
  decodeBuild(input: unknown, expectedHash: string) {
    return decodePersistedPublicationBuild(input, expectedHash).data;
  },
  canonicalIdentity: publicationCanonicalIdentity,
  parseSubmissionContentEnvelope(input: unknown) {
    return packageReleaseAuthoringSnapshotDataSchemaV1.shape.content.parse(
      input,
    ).data;
  },
  parseObjectLedger(input: unknown) {
    return publicationObjectLedgerDataSchemaV2.parse(input);
  },
  privateStoreIdentityForEnvironment,
  classifyFinalizationFailure(error: unknown) {
    return classifyPublicationFailure('finalization', error);
  },
  projectPackageRelease,
});
