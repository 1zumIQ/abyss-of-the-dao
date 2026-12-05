import 'server-only';

import type { DaoyuanWikiLegalVersion } from '@daoyuan/auth/contracts';

export type ExternalEmbedAttemptCompletion =
  | { ok: true; sessionToken: string }
  | { ok: false; error: 'cancelled' | 'failed' };

export type ExternalEmbedAttemptState =
  | { status: 'created'; secretDigest: string; legalVersion: DaoyuanWikiLegalVersion }
  | { status: 'started'; secretDigest: string; legalVersion: DaoyuanWikiLegalVersion }
  | {
      status: 'completed';
      secretDigest: string;
      legalVersion: DaoyuanWikiLegalVersion;
      result: ExternalEmbedAttemptCompletion;
    };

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
