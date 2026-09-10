import 'server-only';

export {
  DPOP_ACCESS_TOKEN_SCHEMA_VERSION,
  mintDpopConsumerAccessToken,
  verifyDpopConsumerAccessToken,
  type VerifiedDpopAccessToken,
} from './access-token';
export {
  WIKI_APPLAUSE_CONSUMER_POLICY,
  getConsumerPolicy,
  matchConsumerPolicyResource,
  type ConsumerPolicy,
} from './consumer-policy';
export {
  DPOP_PERSISTENT_CONSUMER_POLICY_IDS,
  getPersistentDpopConsumerPolicy,
} from './consumer-registry';
export {
  claimDpopConsumerAttempt,
  completeDpopConsumerAttempt,
  createDpopConsumerAttempt,
  pollDpopConsumerAttempt,
  type DpopAttemptPollResult,
} from './dpop-attempt';
export type {
  DpopAttemptCompletion,
  DpopAttemptRepository,
  DpopAttemptState,
} from './dpop-attempt-repository';
export { mintDpopConsumerGrant } from './grant';
export {
  parseDpopAttemptCreateRequest,
  parseDpopAttemptResultRequest,
  parseDpopTokenExchangeRequest,
} from './dpop-request';
export type {
  DpopRateLimitResult,
  DpopSecurityRepository,
} from './dpop-security-repository';
export {
  authenticateDpopConsumerRequest,
  type DpopConsumerAuthentication,
  type DpopSecurityFailure,
} from './resource-verifier';
export {
  exchangeDpopConsumerToken,
  type DpopTokenExchangeResult,
} from './token-exchange';
export {
  RedisDpopAttemptRepository,
  createRuntimeDpopAttemptRepository,
} from './redis/redis-dpop-attempt-repository';
export {
  RedisDpopSecurityRepository,
  createRuntimeDpopSecurityRepository,
} from './redis/redis-dpop-security-repository';
