import 'server-only';

import {
  publicationExecutionFenceSchemaV1,
} from '@daoyuan/publication/domain/attempt';
import {
  publicationFailureDataSchemaV1,
  privateStoreIdentityForEnvironment,
} from '@daoyuan/publication/domain/shared';
import {
  publicationObjectLedgerSchema,
} from '@daoyuan/publication/domain';

import {
  decodePersistedPublicationBuild,
  publicationCanonicalIdentity,
} from './canonical';
import { classifyPublicationFailure } from './errors';
import { projectPackageRelease } from './release-projector';
import { submissionContentCodec } from '@daoyuan/domain/submission/content';

/** Publication-owned parsing and projection used by Registry publication. */
export const workshopRegistryPublicationBusinessPort = Object.freeze({
  parseExecutionFence(input: unknown) {
    return publicationExecutionFenceSchemaV1.parse(input);
  },
  parseFailure(input: unknown) {
    return publicationFailureDataSchemaV1.parse(input);
  },
  decodeBuild(input: unknown, expectedHash: string) {
    return decodePersistedPublicationBuild(input, expectedHash).data;
  },
  canonicalIdentity: publicationCanonicalIdentity,
  parseSubmissionContentEnvelope(input: unknown) {
    return submissionContentCodec.decode(input).data;
  },
  parseObjectLedger(input: unknown) {
    return publicationObjectLedgerSchema.parse(input);
  },
  privateStoreIdentityForEnvironment,
  classifyFinalizationFailure(error: unknown) {
    return classifyPublicationFailure('finalization', error);
  },
  projectPackageRelease,
});
