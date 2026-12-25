import 'server-only';

import { createHmac } from 'node:crypto';

import type { AuthEnvironment } from '@daoyuan/auth/session/config';
import { runtimeEnvironmentSchema } from '@daoyuan/schema/runtime-environment';
import * as z from 'zod';

const consumerSubjectSourceSchema = z.string().min(1).max(512);
const consumerSubjectKeySchema = z.instanceof(Uint8Array).refine(
  (value) => value.byteLength >= 32,
);

// This domain label is part of the existing v1 Redis/grant identity contract.
const CONSUMER_SUBJECT_DOMAIN_V1 = 'applause-discord-account:v1';

export function derivePseudonymousConsumerSubject(
  sourceSubject: string,
  config: Readonly<{
    environment: AuthEnvironment;
    hmacSecret: Uint8Array;
  }>,
): string {
  const subject = consumerSubjectSourceSchema.parse(sourceSubject);
  const environment = runtimeEnvironmentSchema.parse(config.environment);
  const hmacSecret = consumerSubjectKeySchema.parse(config.hmacSecret);
  return createHmac('sha256', hmacSecret)
    .update(
      `${CONSUMER_SUBJECT_DOMAIN_V1}\0${environment}\0${subject}`,
      'utf8',
    )
    .digest('hex');
}
