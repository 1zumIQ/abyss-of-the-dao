import 'server-only';

import * as z from 'zod';
import { daoyuanWikiLegalVersionSchema, type DaoyuanWikiLegalVersion } from '@daoyuan/auth/contracts';

import { sessionTokenSchema } from '@daoyuan/auth/session/server';
import { attemptSecretDigestSchema } from '../attempt-secret';

export const completionSchema = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true), sessionToken: sessionTokenSchema }),
  z.strictObject({ ok: z.literal(false), error: z.enum(['cancelled', 'failed']) }),
]);
const fields = {
  secretDigest: attemptSecretDigestSchema,
  legalVersion: daoyuanWikiLegalVersionSchema,
};
export const externalEmbedAttemptStateSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('created'), ...fields }),
  z.strictObject({ status: z.literal('started'), ...fields }),
  z.strictObject({ status: z.literal('completed'), ...fields, result: completionSchema }),
]);

export type ExternalEmbedAttemptCompletion = z.output<typeof completionSchema>;
export type ExternalEmbedAttemptState = z.output<typeof externalEmbedAttemptStateSchema>;

export interface ExternalEmbedAttemptRepository {
  create(
    attemptId: string,
    secretDigest: string,
    legalVersion: DaoyuanWikiLegalVersion,
    ttlSeconds: number,
  ): Promise<boolean>;
  /**
   * Moves a `created` attempt to `started`, bound to `claimDigest`: the SHA-256
   * of the claiming browser's claim token. The binding expires with the
   * attempt. A `started` attempt bound to the same digest is returned again, so
   * the browser whose claim committed after its reply was lost can still start
   * it; every other claim of a `started` attempt is refused.
   */
  claim(attemptId: string, claimDigest: string): Promise<DaoyuanWikiLegalVersion | null>;
  complete(attemptId: string, result: ExternalEmbedAttemptCompletion): Promise<boolean>;
  read(attemptId: string): Promise<ExternalEmbedAttemptState | null>;
  consume(attemptId: string): Promise<ExternalEmbedAttemptState | null>;
}
