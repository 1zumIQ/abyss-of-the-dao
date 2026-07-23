import 'server-only';

import type {
  BoundDpopAttemptEnvelope,
} from '@daoyuan/auth/contracts';

export type DpopAttemptCompletion =
  | { ok: true; subject: string }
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
  claim(attemptId: string): Promise<BoundDpopAttemptEnvelope | null>;
  complete(
    attempt: BoundDpopAttemptEnvelope,
    result: DpopAttemptCompletion,
  ): Promise<boolean>;
  read(attemptId: string): Promise<DpopAttemptState | null>;
  consume(attemptId: string): Promise<DpopAttemptState | null>;
}
