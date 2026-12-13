import 'server-only';

import { promiseFunction } from '@daoyuan/effect-kit/ports';

import { createExternalEmbedAuthAttempt as createAttempt, pollExternalEmbedAuthAttempt as pollAttempt } from './external-attempt';
import {
  parseExternalAuthAttemptCreateRequest as parseAttemptCreate,
  parseExternalAuthAttemptResultRequest as parseAttemptResult,
} from './external-request';

export {
  EXTERNAL_EMBED_AUTH_ATTEMPT_TTL_SECONDS,
  claimExternalEmbedAuthAttempt,
  completeExternalEmbedAuthAttempt,
  digestExternalAuthPollSecret,
  holdsExternalEmbedAuthCompletion,
} from './external-attempt';
export type {
  ExternalEmbedAttemptCompletion,
  ExternalEmbedAttemptRepository,
  ExternalEmbedAttemptState,
} from './external-attempt-repository';
export { createExternalEmbedAttemptRepository } from './redis/attempt-repository';

// The Wiki App awaits these entries, so they stay Promise functions built from
// the Effect operations until its routes move to Effect.
export const createExternalEmbedAuthAttempt = promiseFunction(createAttempt);
export const pollExternalEmbedAuthAttempt = promiseFunction(pollAttempt);
export const parseExternalAuthAttemptCreateRequest = promiseFunction(parseAttemptCreate);
export const parseExternalAuthAttemptResultRequest = promiseFunction(parseAttemptResult);
