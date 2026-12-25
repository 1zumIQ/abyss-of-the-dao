import 'server-only';

import { createHash, timingSafeEqual } from 'node:crypto';

import * as z from 'zod';

/** How a sign-in attempt stores its poll secret and claim token: lowercase hex SHA-256 of the ASCII text. */
export const attemptSecretDigestSchema = z.string().regex(/^[a-f0-9]{64}$/u);

export function digestAttemptSecret(secret: string): string {
  return createHash('sha256').update(secret, 'ascii').digest('hex');
}

/** Compares two stored digests in constant time; a malformed one equals nothing. */
export function attemptSecretDigestsEqual(left: string, right: string): boolean {
  if (
    !attemptSecretDigestSchema.safeParse(left).success
    || !attemptSecretDigestSchema.safeParse(right).success
  ) return false;
  return timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'));
}
