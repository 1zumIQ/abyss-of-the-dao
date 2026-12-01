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

import { classifyPublicationFailure } from './errors';

/** Publication-owned parsing used by Registry publication. */
export const workshopRegistryPublicationBusinessPort = Object.freeze({
  parseExecutionFence(input: unknown) {
    return publicationExecutionFenceSchemaV1.parse(input);
  },
  parseFailure(input: unknown) {
    return publicationFailureDataSchemaV1.parse(input);
  },
  parseObjectLedger(input: unknown) {
    return publicationObjectLedgerSchema.parse(input);
  },
  privateStoreIdentityForEnvironment,
  classifyFinalizationFailure(error: unknown) {
    return classifyPublicationFailure('finalization', error);
  },
});
