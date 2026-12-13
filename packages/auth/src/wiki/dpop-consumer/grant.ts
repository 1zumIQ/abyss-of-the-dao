import 'server-only';

import {
  boundDpopAttemptCodec,
  type BoundDpopAttemptEnvelope,
  DPOP_GRANT_TYPE,
} from '@daoyuan/auth/contracts';
import { createDpopGrantClaims, deriveDpopGrantKey } from '@daoyuan/auth/server/dpop-consumer';
import { SignJWT } from 'jose';
import type { AuthEnvironment } from '@daoyuan/auth/session/config';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { DPOP_PERSISTENT_CONSUMER_POLICY_IDS } from './consumer-registry';

type DpopGrantConfig = Readonly<{
  environment: AuthEnvironment;
  sessionSecret: Uint8Array;
}>;

export const mintDpopConsumerGrant = Effect.fn('auth.mint-dpop-consumer-grant')(function* (
  attemptValue: BoundDpopAttemptEnvelope,
  subject: string,
  config: DpopGrantConfig,
  now: Date = new Date(),
): Effect.fn.Return<string, unknown> {
  const attempt = boundDpopAttemptCodec.decode(attemptValue);
  const claims = createDpopGrantClaims({
    subject,
    jkt: attempt.data.jkt,
    legalVersion: attempt.data.legalVersion,
    consumerPolicyIds: DPOP_PERSISTENT_CONSUMER_POLICY_IDS,
    config,
    now,
  });
  return yield* portStep(() => new SignJWT(claims)
    .setProtectedHeader({ alg: 'HS256', typ: DPOP_GRANT_TYPE })
    .sign(deriveDpopGrantKey(config)));
});
