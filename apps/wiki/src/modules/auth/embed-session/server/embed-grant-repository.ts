import 'server-only';

export interface EmbedGrantRepository {
  storeOneTimeGrant(grant: string, sessionToken: string, ttlSeconds: number): Promise<boolean>;
  consumeOneTimeGrant(grant: string): Promise<string | null>;
}
