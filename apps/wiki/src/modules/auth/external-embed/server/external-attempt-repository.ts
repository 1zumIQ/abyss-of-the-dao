import 'server-only';

export type ExternalEmbedAttemptCompletion =
  | { ok: true; sessionToken: string }
  | { ok: false; error: 'cancelled' | 'failed' };

export type ExternalEmbedAttemptState =
  | { status: 'created'; secretDigest: string }
  | { status: 'started'; secretDigest: string }
  | {
      status: 'completed';
      secretDigest: string;
      result: ExternalEmbedAttemptCompletion;
    };

export interface ExternalEmbedAttemptRepository {
  create(
    attemptId: string,
    secretDigest: string,
    ttlSeconds: number,
  ): Promise<boolean>;
  claim(attemptId: string): Promise<boolean>;
  complete(attemptId: string, result: ExternalEmbedAttemptCompletion): Promise<boolean>;
  read(attemptId: string): Promise<ExternalEmbedAttemptState | null>;
  consume(attemptId: string): Promise<ExternalEmbedAttemptState | null>;
}
