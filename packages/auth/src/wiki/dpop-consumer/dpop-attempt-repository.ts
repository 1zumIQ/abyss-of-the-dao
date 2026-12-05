import 'server-only';

import type {
  BoundDpopAttemptEnvelope,
} from '@daoyuan/auth/contracts';

export type DpopAttemptCompletion =
  | { ok: true; grant: string }
  | { ok: false; error: 'cancelled' | 'failed' };

export type DpopAttemptState =
  | {
      status: 'created' | 'started';
      attempt: BoundDpopAttemptEnvelope;
      secretDigest: string;
    }
  | {
      status: 'completed';
      attempt: BoundDpopAttemptEnvelope;
      secretDigest: string;
      result: DpopAttemptCompletion;
    };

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
