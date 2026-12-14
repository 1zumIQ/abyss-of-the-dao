import 'server-only';

import { promiseFunction } from '@daoyuan/effect-kit/ports';

import { createDpopConsumerAttempt as createAttempt, pollDpopConsumerAttempt as pollAttempt } from './dpop-attempt';
import {
  parseDpopAttemptCreateRequest as parseAttemptCreate,
  parseDpopAttemptResultRequest as parseAttemptResult,
  parseDpopTokenExchangeRequest as parseTokenExchange,
} from './dpop-request';
import { authenticateDpopConsumerRequest as authenticate } from './resource-verifier';
import { exchangeDpopConsumerToken as exchangeToken } from './token-exchange';

export {
  claimDpopConsumerAttempt,
  completeDpopConsumerAttempt,
  holdsDpopConsumerCompletion,
} from './dpop-attempt';
export type {
  DpopAttemptCompletion,
  DpopAttemptRepository,
  DpopAttemptState,
} from './dpop-attempt-repository';
export { mintDpopConsumerGrant } from './grant';
export { mintDpopConsumerAccessToken } from './access-token';
export type { DpopSecurityFailure } from './resource-verifier';
export {
  createDpopAttemptRepository,
} from './redis/attempt-repository';

// The Wiki App awaits these entries, so they stay Promise functions built from
// the Effect operations until its routes move to Effect.
export const createDpopConsumerAttempt = promiseFunction(createAttempt);
export const pollDpopConsumerAttempt = promiseFunction(pollAttempt);
export const parseDpopAttemptCreateRequest = promiseFunction(parseAttemptCreate);
export const parseDpopAttemptResultRequest = promiseFunction(parseAttemptResult);
export const parseDpopTokenExchangeRequest = promiseFunction(parseTokenExchange);
export const authenticateDpopConsumerRequest = promiseFunction(authenticate);
export const exchangeDpopConsumerToken = promiseFunction(exchangeToken);
