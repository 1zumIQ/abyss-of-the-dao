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
  claim(attemptId: string): Promise<DaoyuanWikiLegalVersion | null>;
  complete(attemptId: string, result: ExternalEmbedAttemptCompletion): Promise<boolean>;
  read(attemptId: string): Promise<ExternalEmbedAttemptState | null>;
  consume(attemptId: string): Promise<ExternalEmbedAttemptState | null>;
}
