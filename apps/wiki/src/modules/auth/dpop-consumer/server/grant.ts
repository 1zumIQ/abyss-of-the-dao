import 'server-only';

import {
  boundDpopAttemptCodec,
  type BoundDpopAttemptEnvelope,
} from '@daoyuan/auth/contracts';
import {
  DPOP_GRANT_TYPE,
  createDpopGrantClaims,
  deriveDpopGrantKey,
} from '@daoyuan/auth/server/dpop-consumer';
import { SignJWT } from 'jose';
import type { AuthEnvironment } from '@/modules/auth/session/server';
import { DPOP_PERSISTENT_CONSUMER_POLICY_IDS } from './consumer-registry';

type DpopGrantConfig = Readonly<{
  environment: AuthEnvironment;
  sessionSecret: Uint8Array;
}>;

export async function mintDpopConsumerGrant(
  attemptValue: BoundDpopAttemptEnvelope,
  subject: string,
  config: DpopGrantConfig,
  now = new Date(),
): Promise<string> {
  const attempt = boundDpopAttemptCodec.decode(attemptValue);
  const claims = createDpopGrantClaims({
    subject,
    jkt: attempt.data.jkt,
    legalVersion: attempt.data.legalVersion,
    consumerPolicyIds: DPOP_PERSISTENT_CONSUMER_POLICY_IDS,
    config,
    now,
  });
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'HS256', typ: DPOP_GRANT_TYPE })
    .sign(deriveDpopGrantKey(config));
}
