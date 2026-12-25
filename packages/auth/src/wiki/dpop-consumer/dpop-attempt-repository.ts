import 'server-only';

import * as z from 'zod';
import { boundDpopAttemptCodec, dpopCompactJwtSchema, type BoundDpopAttemptEnvelope } from '@daoyuan/auth/contracts';

import { attemptSecretDigestSchema } from '../attempt-secret';

export const completionSchema = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true), grant: dpopCompactJwtSchema }),
  z.strictObject({ ok: z.literal(false), error: z.enum(['cancelled', 'failed']) }),
]);
const fields = {
  attempt: boundDpopAttemptCodec.currentSchema,
  secretDigest: attemptSecretDigestSchema,
};
export const dpopAttemptStateSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('created'), ...fields }),
  z.strictObject({ status: z.literal('started'), ...fields }),
  z.strictObject({ status: z.literal('completed'), ...fields, result: completionSchema }),
]);

export type DpopAttemptCompletion = z.output<typeof completionSchema>;
export type DpopAttemptState = z.output<typeof dpopAttemptStateSchema>;

export interface DpopAttemptRepository {
  create(
    attempt: BoundDpopAttemptEnvelope,
    secretDigest: string,
    ttlSeconds: number,
  ): Promise<boolean>;
  /**
   * Moves a `created` attempt to `started`, bound to `claimDigest` as the
   * external attempt repository's claim is: a `started` attempt answers only
   * the claim digest that started it.
   */
  claim(attemptId: string, claimDigest: string): Promise<BoundDpopAttemptEnvelope | null>;
  complete(
    attempt: BoundDpopAttemptEnvelope,
    result: DpopAttemptCompletion,
  ): Promise<boolean>;
  read(attemptId: string): Promise<DpopAttemptState | null>;
  consume(attemptId: string): Promise<DpopAttemptState | null>;
}
